import { useEffect } from 'react';

let activeLockCount = 0;
let savedScrollY = 0;
let prevHtmlOverflow = '';
let prevBodyOverflow = '';
let prevBodyPosition = '';
let prevBodyTop = '';
let prevBodyLeft = '';
let prevBodyRight = '';
let prevBodyWidth = '';

function lockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (activeLockCount === 0) {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    const html = document.documentElement;
    const body = document.body;

    prevHtmlOverflow = html.style.overflow;
    prevBodyOverflow = body.style.overflow;
    prevBodyPosition = body.style.position;
    prevBodyTop = body.style.top;
    prevBodyLeft = body.style.left;
    prevBodyRight = body.style.right;
    prevBodyWidth = body.style.width;

    // Position-fixed lock prevents iOS Safari & Android Chrome from scrolling background content
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
  }

  activeLockCount += 1;
}

function unlockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeLockCount <= 0) return;

  activeLockCount -= 1;
  if (activeLockCount === 0) {
    const html = document.documentElement;
    const body = document.body;

    html.style.overflow = prevHtmlOverflow;
    body.style.overflow = prevBodyOverflow;
    body.style.position = prevBodyPosition;
    body.style.top = prevBodyTop;
    body.style.left = prevBodyLeft;
    body.style.right = prevBodyRight;
    body.style.width = prevBodyWidth;

    window.scrollTo(0, savedScrollY);
  }
}

/**
 * Reference-counted, iOS-Safari-safe body scroll lock for modals, confirmation dialogs,
 * bottom sheets, and navigation drawers.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [locked]);
}
