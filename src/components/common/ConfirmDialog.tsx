import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, AlertTriangle, CheckCircle2, HelpCircle, Loader2, Trash2, X } from 'lucide-react';

export type ConfirmVariant = 'destructive' | 'warning' | 'info' | 'custom';

export interface ConfirmOptions {
  title: string;
  description: string;
  details?: string;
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

    // Return focus to triggering element
    if (triggerElementRef.current && typeof triggerElementRef.current.focus === 'function') {
      triggerElementRef.current.focus();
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
          <div className="w-11 h-11 rounded-full bg-red-100 flex items-center justify-center text-red-600 mb-2">
            <Trash2 className="w-5 h-5 stroke-[2.2]" />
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
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4 select-none"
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
              transition={{ duration: 0.15 }}
              onClick={() => handleClose(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-[4px]"
            />

            {/* iOS Style Alert Card / Bottom Action Sheet */}
            <motion.div
              initial={{ scale: 0.94, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-full max-w-[340px] sm:max-w-[360px] bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-[26px] shadow-2xl p-5 text-center z-10 flex flex-col items-center"
            >
              {/* Contextual Icon */}
              {renderIcon()}

              {/* Title */}
              <h2
                id="confirm-dialog-title"
                className="text-base sm:text-[17px] font-bold text-slate-900 leading-snug tracking-tight"
              >
                {dialogState.options.title}
              </h2>

              {/* Consequence Description */}
              <p
                id="confirm-dialog-desc"
                className="mt-1.5 text-xs sm:text-[13px] text-slate-600 leading-relaxed max-w-[280px]"
              >
                {dialogState.options.description}
              </p>

              {/* Optional highlighted entity details */}
              {dialogState.options.details && (
                <div className="mt-2.5 px-3 py-1.5 rounded-xl bg-slate-100/90 border border-slate-200/60 text-xs font-semibold text-slate-800 max-w-full truncate">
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

              {/* iOS Style Action Buttons */}
              <div className="mt-5 w-full flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => handleClose(false)}
                  className="w-full sm:flex-1 min-h-[44px] py-2.5 px-4 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/80 active:scale-[0.98] rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  {dialogState.options.cancelLabel || 'Cancel'}
                </button>

                <button
                  ref={confirmButtonRef}
                  type="button"
                  disabled={isProcessing}
                  onClick={handleConfirmAction}
                  className={`w-full sm:flex-1 min-h-[44px] py-2.5 px-4 text-xs sm:text-sm font-semibold text-white rounded-xl transition-all active:scale-[0.98] cursor-pointer shadow-xs disabled:opacity-60 flex items-center justify-center gap-1.5 ${
                    dialogState.options.confirmButtonClassName ||
                    (variant === 'destructive'
                      ? 'bg-red-600 hover:bg-red-700'
                      : variant === 'warning'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#087F5B] hover:bg-[#06674A]')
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
