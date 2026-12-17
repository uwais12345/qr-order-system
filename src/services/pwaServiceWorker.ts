export interface PwaServiceWorker {
  scriptURL: string;
  state: string;
  addEventListener(type: 'statechange', listener: EventListener): void;
  removeEventListener(type: 'statechange', listener: EventListener): void;
  postMessage(message: unknown): void;
}

export interface PwaServiceWorkerRegistration {
  scope: string;
  active: PwaServiceWorker | null;
  waiting: PwaServiceWorker | null;
  installing: PwaServiceWorker | null;
  addEventListener(type: 'updatefound', listener: EventListener): void;
  removeEventListener(type: 'updatefound', listener: EventListener): void;
  update(): Promise<unknown>;
  unregister(): Promise<boolean>;
}

export interface PwaServiceWorkerContainer {
  controller?: PwaServiceWorker | null;
  register(
    scriptURL: string,
    options?: RegistrationOptions
  ): Promise<PwaServiceWorkerRegistration>;
  getRegistrations(): Promise<readonly PwaServiceWorkerRegistration[]>;
  addEventListener?(type: 'controllerchange', listener: EventListener): void;
  removeEventListener?(type: 'controllerchange', listener: EventListener): void;
}

export function isCustomerQrRoute(pathname: string): boolean {
  const normalized = pathname.trim().toLowerCase();
  return normalized === '/menu' || normalized.startsWith('/menu/');
}

export interface PwaUpdateLifecycleOptions {
  serviceWorkers: PwaServiceWorkerContainer;
  registration: PwaServiceWorkerRegistration;
  isCustomerPortal: boolean;
  onUpdateAvailable: (available: boolean) => void;
  onReload: () => void;
  shouldAllowReload?: () => boolean;
  onUpdateApplied?: () => void;
}

export interface PwaUpdateLifecycleHandle {
  applyUpdate: () => boolean;
  applySilentUpdateIfWaiting: () => boolean;
  cleanup: () => void;
}

/**
 * Manages the Service Worker update lifecycle across single and multiple tabs:
 * - Only surfaces update availability when a genuine waiting worker exists with an active controller.
 * - Clears update availability on all tabs when `controllerchange` fires or the waiting worker activates.
 * - Guards against infinite reload loops via `updateRequested` + `reloaded` flags and optional `shouldAllowReload`.
 * - Supports silent activation (without forced mid-session reload) on Customer QR routes.
 */
export function attachServiceWorkerUpdateLifecycle(
  options: PwaUpdateLifecycleOptions
): PwaUpdateLifecycleHandle {
  const {
    serviceWorkers,
    registration,
    isCustomerPortal,
    onUpdateAvailable,
    onReload,
    shouldAllowReload = () => true,
    onUpdateApplied,
  } = options;

  let disposed = false;
  let updateRequested = false;
  let reloaded = false;
  let trackedInstalling: PwaServiceWorker | null = null;
  let trackedWaiting: PwaServiceWorker | null = null;

  const triggerReloadOnce = () => {
    if (disposed || reloaded || !updateRequested) return;
    if (!shouldAllowReload()) return;
    reloaded = true;
    updateRequested = false;
    onUpdateApplied?.();
    onReload();
  };

  const handleWaitingStateChange = () => {
    if (disposed || !trackedWaiting) return;
    if (trackedWaiting.state === 'activated') {
      onUpdateAvailable(false);
      triggerReloadOnce();
    } else if (trackedWaiting.state === 'redundant') {
      onUpdateAvailable(false);
    }
  };

  const trackWaitingWorker = (worker: PwaServiceWorker | null) => {
    if (trackedWaiting === worker) return;
    trackedWaiting?.removeEventListener('statechange', handleWaitingStateChange);
    trackedWaiting = worker;
    if (trackedWaiting) {
      trackedWaiting.addEventListener('statechange', handleWaitingStateChange);
    }
  };

  const syncWaitingState = () => {
    if (disposed) return;
    const waiting = registration.waiting;
    trackWaitingWorker(waiting);
    if (waiting && waiting.state !== 'redundant' && waiting.state !== 'activated' && serviceWorkers.controller) {
      onUpdateAvailable(!isCustomerPortal);
    } else {
      onUpdateAvailable(false);
    }
  };

  const handleInstallingStateChange = () => {
    if (disposed || !trackedInstalling) return;
    if (trackedInstalling.state === 'installed' && serviceWorkers.controller) {
      syncWaitingState();
    }
  };

  const handleUpdateFound = () => {
    if (disposed) return;
    const nextInstalling = registration.installing;
    if (trackedInstalling && trackedInstalling !== nextInstalling) {
      trackedInstalling.removeEventListener('statechange', handleInstallingStateChange);
    }
    trackedInstalling = nextInstalling;
    trackedInstalling?.addEventListener('statechange', handleInstallingStateChange);
  };

  const handleControllerChange = () => {
    if (disposed) return;
    onUpdateAvailable(false);
    trackWaitingWorker(null);
    triggerReloadOnce();
  };

  serviceWorkers.addEventListener?.('controllerchange', handleControllerChange);
  registration.addEventListener('updatefound', handleUpdateFound);

  // Sync initial waiting / installing state
  if (registration.installing) {
    handleUpdateFound();
  }
  syncWaitingState();

  const applyUpdate = (): boolean => {
    const waitingWorker = registration.waiting;
    if (!waitingWorker || waitingWorker.state === 'activated' || waitingWorker.state === 'redundant') {
      onUpdateAvailable(false);
      return false;
    }

    trackWaitingWorker(waitingWorker);
    updateRequested = true;
    onUpdateAvailable(false);
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    return true;
  };

  const applySilentUpdateIfWaiting = (): boolean => {
    const waitingWorker = registration.waiting;
    if (!waitingWorker || waitingWorker.state === 'activated' || waitingWorker.state === 'redundant') {
      return false;
    }
    // Activate silently without forcing a mid-session reload (next navigation gets the new shell)
    updateRequested = false;
    onUpdateAvailable(false);
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    return true;
  };

  const cleanup = () => {
    disposed = true;
    serviceWorkers.removeEventListener?.('controllerchange', handleControllerChange);
    registration.removeEventListener('updatefound', handleUpdateFound);
    trackedInstalling?.removeEventListener('statechange', handleInstallingStateChange);
    trackedWaiting?.removeEventListener('statechange', handleWaitingStateChange);
    trackedInstalling = null;
    trackedWaiting = null;
  };

  return {
    applyUpdate,
    applySilentUpdateIfWaiting,
    cleanup,
  };
}

export function isServeQRServiceWorkerRegistration(
  registration: PwaServiceWorkerRegistration,
  origin: string
): boolean {
  if (registration.scope !== `${origin.replace(/\/$/, '')}/`) return false;
  const worker =
    registration.active ?? registration.waiting ?? registration.installing;
  if (!worker) return false;

  try {
    const script = new URL(worker.scriptURL, origin);
    return script.origin === origin && script.pathname === '/sw.js';
  } catch {
    return false;
  }
}

export function registerServeQRServiceWorker(
  serviceWorkers: Pick<PwaServiceWorkerContainer, 'register'>
): Promise<PwaServiceWorkerRegistration> {
  return serviceWorkers.register('/sw.js', { scope: '/' });
}

export async function unregisterServeQRServiceWorkers(
  serviceWorkers: Pick<PwaServiceWorkerContainer, 'getRegistrations'>,
  origin: string
): Promise<void> {
  const registrations = await serviceWorkers.getRegistrations();
  const serveQrRegistrations = registrations.filter((registration) =>
    isServeQRServiceWorkerRegistration(registration, origin)
  );
  const results = await Promise.all(
    serveQrRegistrations.map((registration) => registration.unregister())
  );
  if (results.some((unregistered) => !unregistered)) {
    throw new Error('A previous Buffet QR service worker could not be unregistered.');
  }
}
