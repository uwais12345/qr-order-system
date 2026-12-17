import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export type PwaInstallStatus =
  | 'installed'
  | 'prompt-ready'
  | 'install-pending'
  | 'ios-manual'
  | 'unsupported';
export type PwaBrowser =
  | 'ios-safari'
  | 'ios-other'
  | 'windows-edge'
  | 'windows-chrome'
  | 'android-chrome'
  | 'unsupported';

export interface PwaInstallGuide {
  title: string;
  instructions: string;
}

const ONE_TIME_HINT_DISMISSED_KEY = 'serveqr_pwa_hint_dismissed_v1';
const INSTALLED_STORAGE_KEY = 'serveqr_pwa_installed_v1';

export function detectIsIosSafari(userAgent: string, maxTouchPoints = 0): boolean {
  const ua = userAgent || '';
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (!isIosDevice) return false;
  const isSafari = /Safari/i.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  return isSafari && !isOtherIosBrowser;
}

export function detectPwaBrowser(userAgent: string, maxTouchPoints = 0): PwaBrowser {
  const ua = userAgent || '';
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (isIosDevice) return detectIsIosSafari(ua, maxTouchPoints) ? 'ios-safari' : 'ios-other';
  if (/Windows NT/i.test(ua) && /Edg\//i.test(ua)) return 'windows-edge';
  if (/Windows NT/i.test(ua) && /Chrome\//i.test(ua)) return 'windows-chrome';
  if (/Android/i.test(ua) && /Chrome\//i.test(ua) && !/EdgA?\//i.test(ua)) {
    return 'android-chrome';
  }
  return 'unsupported';
}

export function getPwaInstallGuide(browser: PwaBrowser): PwaInstallGuide {
  switch (browser) {
    case 'ios-safari':
      return {
        title: 'Add Buffet QR to Home Screen',
        instructions: 'In Safari, tap Share → Add to Home Screen → Add.',
      };
    case 'ios-other':
      return {
        title: 'Install from Safari',
        instructions: 'Open this page in Safari, then tap Share → Add to Home Screen → Add.',
      };
    case 'windows-edge':
      return {
        title: 'Install Buffet QR in Edge',
        instructions:
          'Open Settings and more (…) → Apps → Install this site as an app, then confirm.',
      };
    case 'windows-chrome':
      return {
        title: 'Install Buffet QR in Chrome',
        instructions:
          'Use the Install icon in the address bar, or open ⋮ → Cast, save, and share → Install page as app.',
      };
    case 'android-chrome':
      return {
        title: 'Install Buffet QR in Chrome',
        instructions: 'Open ⋮ → Install app (or Add to Home screen), then confirm.',
      };
    default:
      return {
        title: 'Install options',
        instructions:
          'Buffet QR works in this browser. For a Windows app, open this site in the latest Chrome or Edge and use its Install app option.',
      };
  }
}

export function getRestaurantInstallSteps(browser: PwaBrowser): string[] {
  switch (browser) {
    case 'windows-chrome':
      return [
        'Open the Restaurant Portal in Chrome.',
        'Click the Install icon in the address bar, if available.',
        'Otherwise, open the Chrome menu (⋮).',
        'Select Cast, save and share → Install page as app (wording may vary).',
        'Confirm installation.',
        'Open ServeQR from your desktop or Start menu.',
      ];
    case 'windows-edge':
      return [
        'Open the Restaurant Portal in Microsoft Edge.',
        'Open the Edge menu (⋯).',
        'Select Apps → Install this site as an app.',
        'Confirm installation.',
        'Open ServeQR from your desktop or Start menu.',
      ];
    default:
      return [
        'For the desktop app, open the Restaurant Portal in the latest Chrome or Microsoft Edge on Windows.',
        'Use the browser install option and confirm installation.',
        'Open ServeQR from your desktop or Start menu.',
      ];
  }
}

export function resolvePwaInstallStatus(params: {
  isStandalone: boolean;
  hasDeferredPrompt: boolean;
  isIosSafari: boolean;
  isPromptPending?: boolean;
}): PwaInstallStatus {
  if (params.isStandalone) return 'installed';
  if (params.isPromptPending) return 'install-pending';
  if (params.hasDeferredPrompt) return 'prompt-ready';
  if (params.isIosSafari) return 'ios-manual';
  return 'unsupported';
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const standaloneMedia = window.matchMedia?.('(display-mode: standalone)')?.matches;
    const iosStandalone = Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
    return Boolean(standaloneMedia || iosStandalone);
  } catch {
    return false;
  }
}

function checkPersistedInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(INSTALLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(
    () => checkIsStandalone() || checkPersistedInstalled()
  );
  const [isInstallPromptPending, setIsInstallPromptPending] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [showUnsupportedInfo, setShowUnsupportedInfo] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [hintDismissed, setHintDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem(ONE_TIME_HINT_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const isIosSafari =
    typeof navigator !== 'undefined'
      ? detectIsIosSafari(navigator.userAgent, navigator.maxTouchPoints ?? 0)
      : false;
  const browser =
    typeof navigator !== 'undefined'
      ? detectPwaBrowser(navigator.userAgent, navigator.maxTouchPoints ?? 0)
      : 'unsupported';
  const installGuide = getPwaInstallGuide(browser);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const standaloneQuery = window.matchMedia?.('(display-mode: standalone)');
    const updateStandaloneState = () => {
      const standalone = checkIsStandalone();
      if (standalone) {
        try {
          window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
        } catch {
          // Ignore storage failures
        }
        setIsInstalled(true);
        setIsInstallPromptPending(false);
      }
    };
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (!checkIsStandalone()) {
        try {
          window.localStorage.removeItem(INSTALLED_STORAGE_KEY);
        } catch {
          // Ignore storage failures
        }
        setIsInstalled(false);
      }
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      try {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
      } catch {
        // Ignore storage failures
      }
      setIsInstalled(true);
      setIsInstallPromptPending(false);
      setDeferredPrompt(null);
      setShowIosGuide(false);
      setShowUnsupportedInfo(false);
      setInstallError(null);
    };

    const navWithRelatedApps = window.navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string; url?: string; platform?: string }>>;
    };
    if (typeof navWithRelatedApps.getInstalledRelatedApps === 'function') {
      navWithRelatedApps
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0) {
            try {
              window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
            } catch {
              // Ignore storage failures
            }
            setIsInstalled(true);
            setIsInstallPromptPending(false);
          }
        })
        .catch(() => {
          // Ignore unsupported environments
        });
    }

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', updateStandaloneState);
    document.addEventListener('visibilitychange', updateStandaloneState);
    if (typeof standaloneQuery?.addEventListener === 'function') {
      standaloneQuery.addEventListener('change', updateStandaloneState);
    } else {
      standaloneQuery?.addListener(updateStandaloneState);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', updateStandaloneState);
      document.removeEventListener('visibilitychange', updateStandaloneState);
      if (typeof standaloneQuery?.removeEventListener === 'function') {
        standaloneQuery.removeEventListener('change', updateStandaloneState);
      } else {
        standaloneQuery?.removeListener(updateStandaloneState);
      }
    };
  }, []);

  const installStatus = resolvePwaInstallStatus({
    isStandalone: isInstalled,
    hasDeferredPrompt: Boolean(deferredPrompt),
    isIosSafari,
    isPromptPending: isInstallPromptPending,
  });

  const dismissOneTimeHint = useCallback(() => {
    setHintDismissed(true);
    try {
      window.localStorage.setItem(ONE_TIME_HINT_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);
  const clearInstallError = useCallback(() => setInstallError(null), []);

  const triggerInstall = useCallback(async () => {
    if (installStatus === 'installed') return;

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstallPromptPending(true);
        }
      } catch {
        setInstallError('The browser could not open the install prompt. Use the manual steps below.');
        setShowUnsupportedInfo(true);
      } finally {
        setDeferredPrompt(null);
      }
      return;
    }

    if (isIosSafari) {
      setShowIosGuide(true);
      return;
    }

    setShowUnsupportedInfo(true);
  }, [deferredPrompt, installStatus, isIosSafari]);

  const showSubtleHint =
    !isInstalled && !hintDismissed && (installStatus === 'prompt-ready' || installStatus === 'ios-manual');

  return {
    installStatus,
    isInstalled,
    isInstallPromptPending,
    isOnline,
    isIosSafari,
    browser,
    installGuide,
    installError,
    clearInstallError,
    showIosGuide,
    setShowIosGuide,
    showUnsupportedInfo,
    setShowUnsupportedInfo,
    hintDismissed,
    showSubtleHint,
    dismissOneTimeHint,
    triggerInstall,
  };
}
