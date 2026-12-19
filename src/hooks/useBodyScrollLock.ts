import { useEffect } from 'react';

let activeLockCount = 0;
let prevHtmlOverflow = '';
let prevBodyOverflow = '';
let prevBodyOverscroll = '';
let prevBodyPaddingRight = '';

function lockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (activeLockCount === 0) {
    const html = document.documentElement;
    const body = document.body;

    prevHtmlOverflow = html.style.overflow;
    prevBodyOverflow = body.style.overflow;
    prevBodyOverscroll = body.style.overscrollBehavior;
    prevBodyPaddingRight = body.style.paddingRight;

    // Compensate for any disappearing scrollbar so background layout never shifts horizontally
    const scrollbarGap = window.innerWidth - html.clientWidth;
    if (scrollbarGap > 0) {
      const computedPadRight = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${computedPadRight + scrollbarGap}px`;
    }

    // Overflow lock without position:fixed prevents sticky-header jumps & smooth-scroll snapback
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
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
    body.style.overscrollBehavior = prevBodyOverscroll;
    body.style.paddingRight = prevBodyPaddingRight;
  }
}

/**
 * Reference-counted body scroll lock for modals, confirmation dialogs,
 * bottom sheets, and navigation drawers without layout shift or scroll-snapback.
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
