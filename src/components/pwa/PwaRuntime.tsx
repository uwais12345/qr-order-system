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
  registerServeQRServiceWorker,
  unregisterServeQRServiceWorkers,
  type PwaServiceWorkerRegistration,
} from '../../services/pwaServiceWorker';
import { useServeQR } from '../../store/ServeQRStore';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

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
  const registrationRef = useRef<PwaServiceWorkerRegistration | null>(null);
  const updateRequestedRef = useRef(false);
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
    const waitingWorker = registrationRef.current?.waiting;
    if (!waitingWorker) {
      setUpdateAvailable(false);
      setServiceWorkerMessage('The update is no longer waiting. Reload ServeQR to check again.');
      return;
    }

    updateRequestedRef.current = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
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

      if (!backendMode) {
        markConnected();
        return;
      }

      setConnectionStatus('reconnecting');
      const controller = new AbortController();
      activeController = controller;

      try {
        const response = await fetch('/health', {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('ServeQR health check failed.');
        if (disposed || controller.signal.aborted) return;

        markConnected();
      } catch {
        if (disposed || controller.signal.aborted) return;
        wasDisconnected = true;
        setConnectionStatus('reconnecting');
        const delay = Math.min(1000 * 2 ** attempt, 30000);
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
      setServiceWorkerMessage('This browser does not support offline app updates.');
      return;
    }

    const serviceWorkers = navigator.serviceWorker;
    const isProduction = (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD;
    if (!isProduction) {
      void unregisterServeQRServiceWorkers(serviceWorkers, window.location.origin).catch((error) => {
        console.warn('ServeQR could not remove its development service worker.', error);
        setServiceWorkerMessage('A previous ServeQR offline worker could not be removed.');
      });
      return;
    }

    let disposed = false;
    let registration: PwaServiceWorkerRegistration | null = null;
    let installingWorker: PwaServiceWorkerRegistration['installing'] = null;
    const handleControllerChange = () => {
      if (updateRequestedRef.current) window.location.reload();
    };
    const handleInstallingStateChange = () => {
      if (installingWorker?.state === 'installed' && serviceWorkers.controller) {
        setUpdateAvailable(true);
      }
    };
    const handleUpdateFound = () => {
      installingWorker = registration?.installing ?? null;
      installingWorker?.addEventListener('statechange', handleInstallingStateChange);
    };

    serviceWorkers.addEventListener('controllerchange', handleControllerChange);

    const registerWorker = async () => {
      try {
        const nextRegistration = await registerServeQRServiceWorker(serviceWorkers);
        if (disposed) return;
        registration = nextRegistration;
        registrationRef.current = nextRegistration;
        nextRegistration.addEventListener('updatefound', handleUpdateFound);

        if (nextRegistration.waiting && serviceWorkers.controller) {
          setUpdateAvailable(true);
        }

        try {
          await nextRegistration.update();
        } catch (error) {
          console.warn('ServeQR could not check for a service worker update.', error);
          if (!disposed) {
            setServiceWorkerMessage('Could not check for a ServeQR update. Offline support remains available.');
          }
        }
      } catch (error) {
        console.warn('ServeQR service worker registration failed.', error);
        if (!disposed) {
          setServiceWorkerMessage(
            window.isSecureContext
              ? 'Offline support could not start. You can continue using ServeQR online.'
              : 'Offline support requires HTTPS or localhost. You can continue using ServeQR online.'
          );
        }
      }
    };

    void registerWorker();
    return () => {
      disposed = true;
      serviceWorkers.removeEventListener('controllerchange', handleControllerChange);
      registration?.removeEventListener('updatefound', handleUpdateFound);
      installingWorker?.removeEventListener('statechange', handleInstallingStateChange);
      registrationRef.current = null;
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

  return (
    <div className="relative z-[80]">
      {connectionStatus !== 'online' && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-3 border-b px-4 py-2 text-xs sm:px-6 ${
            connectionStatus === 'offline'
              ? 'border-amber-200 bg-amber-50 text-amber-950'
              : 'border-sky-200 bg-sky-50 text-sky-950'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {connectionStatus === 'offline' ? (
              <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-700 motion-reduce:animate-none" />
            )}
            <span className="font-medium">
              {connectionStatus === 'offline'
                ? 'You are offline. Server-backed changes are not saved or queued.'
                : 'Reconnecting to ServeQR services…'}
            </span>
          </div>
          <button
            type="button"
            onClick={retryConnection}
            className="shrink-0 rounded-md px-2 py-1 font-semibold hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
          >
            Retry
          </button>
        </div>
      )}

      {connectionRestored && connectionStatus === 'online' && (
        <div role="status" aria-live="polite" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-900 sm:px-6">
          Connection restored. Live data is syncing.
        </div>
      )}

      {updateAvailable && (
        <div role="status" aria-live="polite" className="flex items-center justify-between gap-3 border-b border-emerald-200 bg-white px-4 py-2 text-xs text-slate-800 sm:px-6">
          <span className="font-medium">A ServeQR update is ready to install.</span>
          <button
            type="button"
            onClick={applyUpdate}
            className="shrink-0 rounded-md bg-[#087F5B] px-3 py-1.5 font-semibold text-white hover:bg-[#06674A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          >
            Reload to update
          </button>
        </div>
      )}

      {serviceWorkerMessage && (
        <div role="status" aria-live="polite" className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-700 sm:px-6">
          <span>{serviceWorkerMessage}</span>
          <button
            type="button"
            onClick={dismissServiceWorkerMessage}
            aria-label="Dismiss offline support message"
            className="rounded p-1 text-slate-500 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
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

  const isSecure = typeof window !== 'undefined' && window.isSecureContext;
  if (isRestaurantPortal) {
    if (pwa.installStatus === 'installed' && !guideOpen) return null;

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
          aria-label="Install ServeQR on Desktop"
          aria-haspopup="dialog"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#087F5B]/25 bg-emerald-50 px-2.5 text-xs font-semibold text-[#075E45] transition-colors hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] sm:px-3"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">Install ServeQR on Desktop</span>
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
                className="max-h-[min(90vh,760px)] w-full max-w-lg overflow-y-auto rounded-[26px] border border-white/70 bg-white p-5 shadow-[0_24px_80px_rgba(15,23,42,0.22)] sm:p-7"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-start gap-4">
                  <img
                    src="/icons/icon-192.png"
                    alt="ServeQR application icon"
                    className="h-14 w-14 shrink-0 rounded-2xl shadow-sm ring-1 ring-black/5"
                  />
                  <div className="min-w-0 flex-1">
                    <h2
                      id="restaurant-pwa-install-title"
                      className="font-display text-lg font-bold tracking-tight text-slate-900 sm:text-xl"
                    >
                      Install ServeQR Desktop App
                    </h2>
                    <p
                      id="restaurant-pwa-install-description"
                      className="mt-1.5 text-sm leading-relaxed text-slate-600"
                    >
                      Install ServeQR for quick access to your restaurant operations directly from your desktop.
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

                <ul className="mt-5 grid gap-2 sm:grid-cols-3">
                  {[
                    'Launch from your desktop or Start menu',
                    'Open in a focused app window',
                    'Get back to orders and restaurant tools quickly',
                  ].map((benefit) => (
                    <li
                      key={benefit}
                      className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-slate-700"
                    >
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#087F5B]" />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>

                {pwa.installStatus === 'installed' ? (
                  <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4" role="status">
                    <p className="text-sm font-semibold text-emerald-900">ServeQR is installed.</p>
                    <p className="mt-1 text-sm leading-relaxed text-emerald-800">
                      Open ServeQR from your desktop or Start menu, then choose the Restaurant Portal.
                    </p>
                  </div>
                ) : (
                  <>
                    {hasNativeInstallPrompt && (
                      <div className="mt-5 rounded-2xl bg-[#F2F7F5] p-4">
                        <p className="text-sm leading-relaxed text-slate-700">
                          Your browser supports direct installation. Continue below and confirm in the browser prompt.
                        </p>
                        <button
                          type="button"
                          onClick={() => void pwa.triggerInstall()}
                          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#06674A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] focus-visible:ring-offset-2"
                        >
                          <Download className="h-4 w-4" />
                          Install app
                        </button>
                      </div>
                    )}

                    {pwa.installStatus === 'install-pending' && (
                      <p role="status" className="mt-4 rounded-xl bg-sky-50 px-4 py-3 text-sm leading-relaxed text-sky-900">
                        Finish confirming the installation in your browser. ServeQR will show as installed only after the browser confirms it.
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

                    <div className="mt-5 rounded-2xl border border-slate-200 p-4">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {hasNativeInstallPrompt ? `Manual steps in ${browserName}` : `Install using ${browserName}`}
                      </h3>
                      <ol className="mt-3 space-y-2.5">
                        {installSteps.map((step, index) => (
                          <li key={step} className="flex gap-3 text-sm leading-relaxed text-slate-600">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700">
                              {index + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={closeGuide}
                  className="mt-5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B]"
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
        aria-label={`${label} ServeQR`}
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
