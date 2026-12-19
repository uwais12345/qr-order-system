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

createRoot(document.getElementById('root')!).render(<App />);
