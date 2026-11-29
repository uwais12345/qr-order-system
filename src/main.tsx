import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Native mobile app behavior: prevent pinch-to-zoom & gesture zoom on iOS Safari / mobile browsers
if (typeof document !== 'undefined') {
  const preventGestureZoom = (e: Event) => {
    e.preventDefault();
  };
  document.addEventListener('gesturestart', preventGestureZoom, {passive: false});
  document.addEventListener('gesturechange', preventGestureZoom, {passive: false});
  document.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (e.touches.length > 1 && e.cancelable) {
        e.preventDefault();
      }
    },
    {passive: false}
  );
}

// Register ServeQR Service Worker in production builds only (avoid interfering with Vite dev HMR)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if ((import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD) {
      navigator.serviceWorker
        .register('/sw.js', {scope: '/'})
        .then((registration) => {
          registration.update().catch(() => {});
        })
        .catch(() => {
          // Non-fatal: app continues working normally in browser without SW
        });
    } else {
      navigator.serviceWorker.getRegistrations?.().then((regs) => {
        regs.forEach((reg) => {
          void reg.unregister();
        });
      }).catch(() => {});
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);
