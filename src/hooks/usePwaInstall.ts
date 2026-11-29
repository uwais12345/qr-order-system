import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export type PwaInstallStatus = 'installed' | 'prompt-ready' | 'ios-manual' | 'unsupported';

const ONE_TIME_HINT_DISMISSED_KEY = 'serveqr_pwa_hint_dismissed_v1';

export function detectIsIosSafari(userAgent: string, maxTouchPoints = 0): boolean {
  const ua = userAgent || '';
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (!isIosDevice) return false;
  const isSafari = /Safari/i.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  return isSafari && !isOtherIosBrowser;
}

export function resolvePwaInstallStatus(params: {
  isStandalone: boolean;
  hasDeferredPrompt: boolean;
  isIosSafari: boolean;
}): PwaInstallStatus {
  if (params.isStandalone) return 'installed';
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

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsStandalone());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [showUnsupportedInfo, setShowUnsupportedInfo] = useState(false);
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

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowIosGuide(false);
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const installStatus = resolvePwaInstallStatus({
    isStandalone: isInstalled,
    hasDeferredPrompt: Boolean(deferredPrompt),
    isIosSafari,
  });

  const dismissOneTimeHint = useCallback(() => {
    setHintDismissed(true);
    try {
      window.localStorage.setItem(ONE_TIME_HINT_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const triggerInstall = useCallback(async () => {
    if (installStatus === 'installed') return;

    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
        }
      } catch {
        // Ignore cancelled prompt errors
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
    isOnline,
    isIosSafari,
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
