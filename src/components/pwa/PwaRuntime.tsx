import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { usePwaInstall, getRestaurantInstallSteps } from '../../hooks/usePwaInstall';
import {
  attachServiceWorkerUpdateLifecycle,
  isCustomerQrRoute,
  registerServeQRServiceWorker,
  unregisterServeQRServiceWorkers,
  type PwaServiceWorkerContainer,
  type PwaUpdateLifecycleHandle,
} from '../../services/pwaServiceWorker';
import { useServeQR } from '../../store/ServeQRStore';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { getBackendHealthUrl, isValidBackendHealthResponse, parseRetryAfterMs } from '../../services/apiClient';

function isHealthProbeRoute(pathname: string): boolean {
  return /^\/(?:restaurant|super-admin|menu|table|login|activate-account|subscription|subscription-expired|billing|payment-success|payment-failed)(?:\/|$)/i.test(
    pathname
  );
}

type PwaConnectionStatus = 'offline' | 'reconnecting' | 'online';

interface PwaRuntimeContextValue extends ReturnType<typeof usePwaInstall> {
  connectionStatus: PwaConnectionStatus;
  connectionRestored: boolean;
  retryConnection: () => void;
  updateAvailable: boolean;
  applyUpdate: () => void;
  serviceWorkerMessage: string | null;
  dismissServiceWorkerMessage: () => void;
}

const PwaRuntimeContext = createContext<PwaRuntimeContextValue | null>(null);

export function usePwaRuntime(): PwaRuntimeContextValue {
  const context = useContext(PwaRuntimeContext);
  if (!context) {
    throw new Error('usePwaRuntime must be used within PwaRuntimeProvider.');
  }
  return context;
}

interface PwaRuntimeProviderProps {
  children: React.ReactNode;
}

export const PwaRuntimeProvider: React.FC<PwaRuntimeProviderProps> = ({ children }) => {
  const { backendMode } = useServeQR();
  const install = usePwaInstall();
  const retryConnectionRef = useRef<(() => void) | null>(null);
  const updateLifecycleRef = useRef<PwaUpdateLifecycleHandle | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<PwaConnectionStatus>(() => {
    if (typeof navigator === 'undefined' || !navigator.onLine) return 'offline';
    return backendMode ? 'reconnecting' : 'online';
  });
  const [connectionRestored, setConnectionRestored] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [serviceWorkerMessage, setServiceWorkerMessage] = useState<string | null>(null);

  const retryConnection = useCallback(() => {
    retryConnectionRef.current?.();
  }, []);

  const applyUpdate = useCallback(() => {
    const applied = updateLifecycleRef.current?.applyUpdate() ?? false;
    if (!applied) {
      setUpdateAvailable(false);
      setServiceWorkerMessage('The update is no longer waiting. Reload Buffet QR to check again.');
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let retryTimer: number | undefined;
    let restoredTimer: number | undefined;
    let activeController: AbortController | null = null;
    let attempt = 0;
    let wasDisconnected = false;

    const markConnected = () => {
      setConnectionStatus('online');
      attempt = 0;
      if (wasDisconnected) {
        wasDisconnected = false;
        setConnectionRestored(true);
        if (restoredTimer !== undefined) window.clearTimeout(restoredTimer);
        restoredTimer = window.setTimeout(() => setConnectionRestored(false), 2500);
      }
    };

    const checkConnection = async () => {
      if (disposed) return;
      if (!navigator.onLine) {
        wasDisconnected = true;
        setConnectionStatus('offline');
        return;
      }

      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
        retryTimer = undefined;
      }

      if (!backendMode || !isHealthProbeRoute(window.location.pathname)) {
        markConnected();
        return;
      }

      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }

      setConnectionStatus('reconnecting');
      const controller = new AbortController();
      activeController = controller;
      let nextDelayMs: number | null = null;

      try {
        const response = await fetch(getBackendHealthUrl(), {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (response.status === 429) {
          const retryAfter = parseRetryAfterMs(response.headers.get('Retry-After'));
          nextDelayMs = Math.min(Math.max(retryAfter ?? 60_000, 30_000), 120_000);
          throw new Error('Buffet QR health check rate limited.');
        }
        const payload = await response.json().catch(() => null);
        if (!isValidBackendHealthResponse(response, payload)) {
          throw new Error('Buffet QR health check failed.');
        }
        if (disposed || controller.signal.aborted) return;

        markConnected();
      } catch {
        if (disposed || controller.signal.aborted) return;
        wasDisconnected = true;
        setConnectionStatus('reconnecting');
        const delay = nextDelayMs ?? Math.min(1000 * 2 ** attempt, 30000);
        attempt += 1;
        retryTimer = window.setTimeout(() => void checkConnection(), delay);
      } finally {
        if (activeController === controller) activeController = null;
      }
    };

    const handleOffline = () => {
      wasDisconnected = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      activeController?.abort();
      setConnectionRestored(false);
      setConnectionStatus('offline');
    };
    const handleOnline = () => {
      attempt = 0;
      void checkConnection();
    };

    retryConnectionRef.current = () => {
      attempt = 0;
      void checkConnection();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    void checkConnection();

    return () => {
      disposed = true;
      retryConnectionRef.current = null;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      if (restoredTimer !== undefined) window.clearTimeout(restoredTimer);
      activeController?.abort();
    };
  }, [backendMode]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) {
      return;
    }

    const serviceWorkers = navigator.serviceWorker as unknown as PwaServiceWorkerContainer;
    const isProduction = (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD;
    if (!isProduction) {
      void unregisterServeQRServiceWorkers(serviceWorkers, window.location.origin).catch((error) => {
        console.warn('Buffet QR could not remove its development service worker.', error);
        setServiceWorkerMessage('A previous Buffet QR offline worker could not be removed.');
      });
      return;
    }

    let disposed = false;
    const isCustomerPortal = isCustomerQrRoute(window.location.pathname);
    const SW_RELOAD_GUARD_KEY = 'buffetqr_sw_last_reload_ts';
    const RELOAD_COOLDOWN_MS = 15_000;

    const shouldAllowReload = () => {
      try {
        const last = Number(window.sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || 0);
        return !Number.isFinite(last) || Date.now() - last > RELOAD_COOLDOWN_MS;
      } catch {
        return true;
      }
    };

    const markReloaded = () => {
      try {
        window.sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
      } catch {
        // Ignore storage errors in private browsing
      }
    };

    const handleVisibilityChange = () => {
      if (isCustomerPortal && document.visibilityState === 'hidden') {
        updateLifecycleRef.current?.applySilentUpdateIfWaiting();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const registerWorker = async () => {
      try {
        const nextRegistration = await registerServeQRServiceWorker(serviceWorkers);
        if (disposed) return;

        updateLifecycleRef.current?.cleanup();
        updateLifecycleRef.current = attachServiceWorkerUpdateLifecycle({
          serviceWorkers,
          registration: nextRegistration,
          isCustomerPortal,
          onUpdateAvailable: (available) => {
            if (!disposed) setUpdateAvailable(available);
          },
          shouldAllowReload,
          onUpdateApplied: markReloaded,
          onReload: () => {
            window.location.reload();
          },
        });

        try {
          await nextRegistration.update();
        } catch (error) {
          console.warn('Buffet QR could not check for a service worker update.', error);
        }
      } catch (error) {
        console.warn('Buffet QR service worker registration failed.', error);
        if (!disposed) {
          setServiceWorkerMessage(
            window.isSecureContext
              ? 'Offline support could not start. You can continue using Buffet QR online.'
              : 'Offline support requires HTTPS or localhost. You can continue using Buffet QR online.'
          );
        }
      }
    };

    void registerWorker();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      updateLifecycleRef.current?.cleanup();
      updateLifecycleRef.current = null;
    };
  }, []);

  const dismissServiceWorkerMessage = useCallback(() => setServiceWorkerMessage(null), []);
  const contextValue: PwaRuntimeContextValue = {
    ...install,
    connectionStatus,
    connectionRestored,
    retryConnection,
    updateAvailable,
    applyUpdate,
    serviceWorkerMessage,
    dismissServiceWorkerMessage,
  };

  return (
    <PwaRuntimeContext.Provider value={contextValue}>
      <PwaRuntimeNotice />
      {children}
    </PwaRuntimeContext.Provider>
  );
};

const PwaRuntimeNotice: React.FC = () => {
  const {
    connectionStatus,
    connectionRestored,
    retryConnection,
    updateAvailable,
    applyUpdate,
    serviceWorkerMessage,
    dismissServiceWorkerMessage,
  } = usePwaRuntime();

  const isPublicMarketingRoute =
    typeof window !== 'undefined' &&
    ['/', '/about', '/features', '/how-it-works', '/pricing', '/privacy', '/contact', '/book-demo', '/book-demo/success'].includes(
      window.location.pathname
    );

  return (
    <div className={`pointer-events-none fixed inset-x-4 top-[calc(5rem+env(safe-area-inset-top))] z-[80] flex flex-col items-center gap-2 ${isPublicMarketingRoute ? 'min-[991px]:top-24' : 'min-[991px]:top-4'}`}>
      {!isPublicMarketingRoute && connectionStatus !== 'online' && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-[#EAECEF] px-4 py-3 text-xs text-slate-800 shadow-lg"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {connectionStatus === 'offline' ? (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                <WifiOff className="h-3.5 w-3.5" />
              </span>
            ) : (
              <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-sky-700 motion-reduce:animate-none" />
            )}
            <span className="font-medium leading-snug">
              {connectionStatus === 'offline'
                ? 'No internet connection. Please check your Wi-Fi or mobile data.'
                : 'Reconnecting… Please wait.'}
            </span>
          </div>
          <button
            type="button"
            onClick={retryConnection}
            className="shrink-0 rounded-lg px-2.5 py-1 font-semibold text-slate-700 hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            Retry
          </button>
        </div>
      )}

      {connectionRestored && connectionStatus === 'online' && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 shadow-md"
        >
          Back online! Live data is syncing.
        </div>
      )}

      {updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-white px-4 py-2.5 text-xs text-slate-800 shadow-lg"
        >
          <span className="font-medium">A Buffet QR update is ready to install.</span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={applyUpdate}
              className="rounded-lg bg-[#087F5B] px-3 py-1.5 font-semibold text-white hover:bg-[#06674A] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
            >
              Reload to update
            </button>
          </div>
        </div>
      )}

      {serviceWorkerMessage && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 shadow-md"
        >
          <span>{serviceWorkerMessage}</span>
          <button
            type="button"
            onClick={dismissServiceWorkerMessage}
            aria-label="Dismiss offline support message"
            className="rounded p-1 text-slate-500 hover:bg-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

const INSTALLABLE_BROWSERS = new Set([
  'ios-safari',
  'ios-other',
  'windows-edge',
  'windows-chrome',
  'android-chrome',
]);

interface PwaInstallActionProps {
  mode?: 'default' | 'restaurant';
}

export const PwaInstallAction: React.FC<PwaInstallActionProps> = ({ mode = 'default' }) => {
  const pwa = usePwaRuntime();
  const [guideOpen, setGuideOpen] = useState(false);
  const dialogOpen = guideOpen || pwa.showIosGuide || pwa.showUnsupportedInfo;
  const isRestaurantPortal = mode === 'restaurant';
  const restaurantDialogOpen = isRestaurantPortal && guideOpen;
  useBodyScrollLock(isRestaurantPortal && restaurantDialogOpen);

  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    pwa.setShowIosGuide(false);
    pwa.setShowUnsupportedInfo(false);
    pwa.clearInstallError();
  }, [pwa.clearInstallError, pwa.setShowIosGuide, pwa.setShowUnsupportedInfo]);

  useEffect(() => {
    if (!dialogOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGuide();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [closeGuide, dialogOpen]);

  useEffect(() => {
    if (pwa.installStatus === 'installed') {
      setGuideOpen(false);
    }
  }, [pwa.installStatus]);

  const isSecure = typeof window !== 'undefined' && window.isSecureContext;
  if (isRestaurantPortal) {
    if (pwa.installStatus === 'installed') return null;

    const hasNativeInstallPrompt = isSecure && pwa.installStatus === 'prompt-ready';
    const installSteps = getRestaurantInstallSteps(pwa.browser);
    const browserName =
      pwa.browser === 'windows-edge'
        ? 'Microsoft Edge'
        : pwa.browser === 'windows-chrome'
        ? 'Google Chrome'
        : 'Chrome or Microsoft Edge';

    return (
      <>
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          aria-label="Install Buffet QR on Desktop"
          aria-haspopup="dialog"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#087F5B]/25 bg-emerald-50 px-2.5 text-xs font-semibold text-[#075E45] transition-colors hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] sm:px-3"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">Install Buffet QR on Desktop</span>
          <span className="sm:hidden">Install</span>
        </button>

        {restaurantDialogOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
              role="presentation"
              onClick={closeGuide}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="restaurant-pwa-install-title"
                aria-describedby="restaurant-pwa-install-description"
                className="max-h-[min(92vh,720px)] w-full max-w-md overflow-y-auto rounded-[24px] border border-white/70 bg-white p-5 shadow-[0_24px_80px_rgba(15,23,42,0.22)] sm:p-6"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-start gap-4">
                  <img
                    src="/icons/icon-192.png"
                    alt="Buffet QR application icon"
                    className="h-14 w-14 shrink-0 rounded-2xl shadow-sm ring-1 ring-black/5"
                  />
                  <div className="min-w-0 flex-1">
                    <h2
                      id="restaurant-pwa-install-title"
                      className="font-display text-lg font-bold tracking-tight text-slate-900 sm:text-xl"
                    >
                      Install Buffet QR Desktop App
                    </h2>
                    <p
                      id="restaurant-pwa-install-description"
                      className="mt-1.5 text-sm leading-relaxed text-slate-600"
                    >
                      Install Buffet QR for quick access to your restaurant operations directly from your desktop.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeGuide}
                    aria-label="Close installation guide"
                    className="-mr-2 -mt-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <>
                    {hasNativeInstallPrompt ? (
                      <button
                        type="button"
                        onClick={() => void pwa.triggerInstall()}
                        className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#06674A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] focus-visible:ring-offset-2"
                      >
                        <Download className="h-4 w-4" />
                        Install app
                      </button>
                    ) : (
                      <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600">
                        Open your {browserName} menu and choose <span className="font-medium text-slate-900">Install app</span> to add Buffet QR to your desktop.
                      </p>
                    )}

                    {pwa.installStatus === 'install-pending' && (
                      <p role="status" className="mt-4 rounded-xl bg-sky-50 px-4 py-3 text-sm leading-relaxed text-sky-900">
                        Finish confirming the installation in your browser. Buffet QR will show as installed only after the browser confirms it.
                      </p>
                    )}

                    {pwa.installError && (
                      <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
                        {pwa.installError}
                      </p>
                    )}

                    {!isSecure && (
                      <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
                        Installation requires a secure HTTPS connection. Local development on localhost is also supported.
                      </p>
                    )}

                </>

                <button
                  type="button"
                  onClick={closeGuide}
                  className="mt-3 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B]"
                >
                  Close
                </button>
              </section>
            </div>,
            document.body
          )}
      </>
    );
  }

  if (
    !isSecure ||
    pwa.installStatus === 'installed' ||
    (!INSTALLABLE_BROWSERS.has(pwa.browser) && pwa.installStatus !== 'prompt-ready')
  ) {
    return null;
  }

  const label =
    pwa.installStatus === 'prompt-ready'
      ? 'Install'
      : pwa.installStatus === 'install-pending'
      ? 'Finish setup'
      : 'Install help';

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (pwa.installStatus === 'prompt-ready') {
            void pwa.triggerInstall();
          } else {
            setGuideOpen(true);
          }
        }}
        aria-label={`${label} Buffet QR`}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] sm:px-3"
      >
        <Download className="h-3.5 w-3.5 shrink-0 text-[#087F5B]" />
        <span className="hidden sm:inline">{label}</span>
      </button>

      {dialogOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4"
            role="presentation"
            onClick={closeGuide}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-help-title"
              aria-describedby="pwa-install-help-description"
              className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <img
                  src="/icons/icon-192.png"
                  alt=""
                  className="h-11 w-11 rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <h2 id="pwa-install-help-title" className="font-display text-base font-bold text-slate-900">
                    {pwa.installGuide.title}
                  </h2>
                  <p id="pwa-install-help-description" className="mt-1 text-sm leading-relaxed text-slate-600">
                    {pwa.installGuide.instructions}
                  </p>
                </div>
              </div>
              {pwa.installError && (
                <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {pwa.installError}
                </p>
              )}
              <button
                type="button"
                onClick={closeGuide}
                className="mt-5 min-h-10 w-full rounded-lg bg-[#087F5B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#06674A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
              >
                Got it
              </button>
            </section>
          </div>,
          document.body
        )}
    </>
  );
};
