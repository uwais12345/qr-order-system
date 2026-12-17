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
  register(
    scriptURL: string,
    options?: RegistrationOptions
  ): Promise<PwaServiceWorkerRegistration>;
  getRegistrations(): Promise<readonly PwaServiceWorkerRegistration[]>;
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
