import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogShellProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  describedBy?: string;
  children: React.ReactNode;
  panelClassName?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  canClose?: boolean;
  lockScroll?: boolean;
  trapFocus?: boolean;
  initialFocusSelector?: string;
  backdropClassName?: string;
  legacyAnimation?: boolean;
  returnFocus?: () => HTMLElement | null;
}

export const DialogShell: React.FC<DialogShellProps> = ({
  open,
  onClose,
  labelledBy,
  describedBy,
  children,
  panelClassName = '',
  closeOnBackdrop = false,
  closeOnEscape = true,
  canClose = true,
  lockScroll = true,
  trapFocus = true,
  initialFocusSelector,
  backdropClassName = 'bg-slate-900/40 backdrop-blur-[4px]',
  legacyAnimation = false,
  returnFocus,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock(lockScroll && open);

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const panel = panelRef.current;
    const focusTarget =
      (initialFocusSelector
        ? panel?.querySelector<HTMLElement>(initialFocusSelector)
        : null) ??
      panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
      panel;
    const frame = window.requestAnimationFrame(() => {
      focusTarget?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      const target = returnFocus?.() ?? previousFocus;
      if (target?.isConnected && !target.closest('[inert]')) {
        target.focus({ preventScroll: true });
      }
    };
  }, [initialFocusSelector, open, returnFocus]);

  useEffect(() => {
    if (!open) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !closeOnEscape || !canClose) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [canClose, closeOnEscape, onClose, open]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!trapFocus || event.key !== 'Tab') return;

    const panel = panelRef.current;
    if (!panel) return;

    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    ).filter((element) => !element.closest('[inert]') && !element.closest('[aria-hidden="true"]'));

    if (focusable.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const activeElement = document.activeElement;

    if (event.shiftKey && (activeElement === first || !panel.contains(activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (activeElement === last || !panel.contains(activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain"
          onKeyDown={handleKeyDown}
        >
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (closeOnBackdrop && canClose) onClose();
            }}
            className={`fixed inset-0 ${backdropClassName}`}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            aria-describedby={describedBy}
            tabIndex={-1}
            initial={
              legacyAnimation
                ? { opacity: 0, scale: 1.06 }
                : { opacity: 0, scale: 0.98, y: 6 }
            }
            animate={
              legacyAnimation
                ? { opacity: 1, scale: 1 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              legacyAnimation
                ? { opacity: 0, scale: 0.96 }
                : { opacity: 0, scale: 0.98, y: 6 }
            }
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={`relative z-10 w-full bg-white/95 backdrop-blur-2xl border border-slate-200/80 rounded-2xl shadow-2xl ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
};
