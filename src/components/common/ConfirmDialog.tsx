import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, AlertTriangle, CheckCircle2, HelpCircle, Loader2, X } from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { FoodImage } from '../FoodImage';

const MaterialDeleteIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M7 21q-.825 0-1.412-.587T5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413T17 21H7ZM17 6H7v13h10V6ZM9 17h2V8H9v9Zm4 0h2V8h-2v9ZM7 6v13V6Z" />
  </svg>
);

export type ConfirmVariant = 'destructive' | 'warning' | 'info' | 'custom';

export interface ConfirmItemPreview {
  imageUrl?: string;
  title: string;
  subtitle?: string;
}

export interface ConfirmOptions {
  title: string;
  description: string;
  details?: string;
  preview?: ConfirmItemPreview;
  variant?: ConfirmVariant;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmButtonClassName?: string;
  icon?: React.ReactNode;
  onConfirm?: () => Promise<void> | void;
}

interface ConfirmContextType {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextType | undefined>(undefined);

export const useConfirm = () => {
  const context = useContext(ConfirmContext);
  if (!context) {
    throw new Error('useConfirm must be used within a ConfirmProvider');
  }
  return context;
};

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dialogState, setDialogState] = useState<{
    isOpen: boolean;
    options: ConfirmOptions;
    resolve?: (value: boolean) => void;
  } | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    // Record triggering element to return focus after dialog closes
    if (typeof document !== 'undefined') {
      triggerElementRef.current = document.activeElement as HTMLElement | null;
    }
    setErrorMessage(null);
    setIsProcessing(false);

    return new Promise<boolean>((resolve) => {
      setDialogState({
        isOpen: true,
        options,
        resolve,
      });
    });
  }, []);

  const handleClose = (result: boolean) => {
    if (isProcessing) return; // Prevent closing while processing async action
    if (dialogState?.resolve) {
      dialogState.resolve(result);
    }
    setDialogState(null);
    setIsProcessing(false);
    setErrorMessage(null);

    // Return focus to triggering element without jumping scroll position
    if (triggerElementRef.current && typeof triggerElementRef.current.focus === 'function') {
      triggerElementRef.current.focus({ preventScroll: true });
    }
  };

  const handleConfirmAction = async () => {
    if (isProcessing) return;
    setErrorMessage(null);

    if (dialogState?.options.onConfirm) {
      try {
        setIsProcessing(true);
        await Promise.resolve(dialogState.options.onConfirm());
        setIsProcessing(false);
        handleClose(true);
      } catch (err: any) {
        setIsProcessing(false);
        setErrorMessage(err?.message || 'Operation failed. Please try again.');
      }
    } else {
      handleClose(true);
    }
  };

  // Lock background page scroll (including iOS Safari) while confirmation dialog is open
  useBodyScrollLock(Boolean(dialogState?.isOpen));

  // Keyboard navigation & accessibility lock
  useEffect(() => {
    if (!dialogState?.isOpen) return;

    // Focus confirm button when opened
    const timer = setTimeout(() => {
      confirmButtonRef.current?.focus();
    }, 40);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        handleClose(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [dialogState?.isOpen, isProcessing]);

  const variant = dialogState?.options.variant || 'destructive';

  // Variant Iconography
  const renderIcon = () => {
    if (dialogState?.options.icon) return dialogState.options.icon;
    switch (variant) {
      case 'destructive':
        return (
          <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-100 flex items-center justify-center text-red-600 mb-3">
            <MaterialDeleteIcon className="w-6 h-6" />
          </div>
        );
      case 'warning':
        return (
          <div className="w-11 h-11 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 mb-2">
            <AlertTriangle className="w-5 h-5 stroke-[2.2]" />
          </div>
        );
      case 'info':
        return (
          <div className="w-11 h-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-700 mb-2">
            <HelpCircle className="w-5 h-5 stroke-[2.2]" />
          </div>
        );
      default:
        return (
          <div className="w-11 h-11 rounded-full bg-emerald-100 flex items-center justify-center text-[#087F5B] mb-2">
            <CheckCircle2 className="w-5 h-5 stroke-[2.2]" />
          </div>
        );
    }
  };

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}

      <AnimatePresence>
        {dialogState?.isOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 select-none overscroll-contain touch-none"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-desc"
          >
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => handleClose(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-[4px]"
            />

            {/* Centered iOS Alert Card */}
            <motion.div
              initial={{ opacity: 0, scale: 1.06 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-[320px] bg-white/95 backdrop-blur-2xl border border-slate-200/80 rounded-2xl shadow-2xl px-5 pt-5 pb-4 text-center z-10 flex flex-col items-center touch-auto overscroll-contain max-h-[85dvh] overflow-y-auto"
            >
              {/* Contextual Icon */}
              {renderIcon()}

              {/* Title */}
              <h2
                id="confirm-dialog-title"
                className="font-display text-[17px] font-bold text-[#172B4D] leading-snug tracking-tight"
              >
                {dialogState.options.title}
              </h2>

              {/* Consequence Description */}
              <p
                id="confirm-dialog-desc"
                className="mt-1.5 text-[13px] text-slate-600 leading-relaxed max-w-[270px]"
              >
                {dialogState.options.description}
              </p>

              {/* Optional Item Preview Card */}
              {dialogState.options.preview && (
                <div className="mt-4 w-full bg-slate-50/90 border border-slate-200/80 rounded-2xl p-3 flex items-center gap-3 text-left">
                  {dialogState.options.preview.imageUrl && (
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-white border border-slate-200/60 shrink-0">
                      <FoodImage
                        src={dialogState.options.preview.imageUrl}
                        alt={dialogState.options.preview.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-display font-bold text-[14px] text-[#172B4D] truncate">
                      {dialogState.options.preview.title}
                    </p>
                    {dialogState.options.preview.subtitle && (
                      <p className="text-[12px] text-slate-500 font-mono mt-0.5 truncate">
                        {dialogState.options.preview.subtitle}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Optional highlighted entity details */}
              {!dialogState.options.preview && dialogState.options.details && (
                <div className="mt-3 px-3 py-1.5 rounded-xl bg-slate-100/90 border border-slate-200/60 text-xs font-semibold text-slate-800 max-w-full truncate">
                  {dialogState.options.details}
                </div>
              )}

              {/* Error Message if API/action fails */}
              {errorMessage && (
                <div
                  role="alert"
                  className="mt-3 w-full p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2 text-left"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span className="truncate">{errorMessage}</span>
                </div>
              )}

              {/* Side-by-side Action Buttons */}
              <div className="mt-4 w-full grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => handleClose(false)}
                  className="w-full min-h-[40px] py-2 px-3 text-[13px] font-semibold text-[#172B4D] bg-slate-100 hover:bg-slate-200/80 active:scale-[0.98] rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  {dialogState.options.cancelLabel || 'Cancel'}
                </button>

                <button
                  ref={confirmButtonRef}
                  type="button"
                  disabled={isProcessing}
                  onClick={handleConfirmAction}
                  className={`w-full min-h-[40px] py-2 px-3 text-[13px] font-semibold rounded-xl transition-all active:scale-[0.98] cursor-pointer shadow-xs disabled:opacity-60 flex items-center justify-center gap-1.5 ${
                    dialogState.options.confirmButtonClassName ||
                    (variant === 'destructive'
                      ? 'bg-[#FF0033] hover:bg-[#D9002B] active:bg-[#B80024] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]/40 focus-visible:ring-offset-1'
                      : variant === 'warning'
                      ? 'bg-amber-600 hover:bg-amber-700 text-white'
                      : 'bg-[#087F5B] hover:bg-[#06674A] text-white')
                  }`}
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <span>{dialogState.options.confirmLabel || 'Confirm'}</span>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </ConfirmContext.Provider>
  );
};
