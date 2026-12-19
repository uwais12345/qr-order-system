import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, HelpCircle, Loader2 } from 'lucide-react';
import { FoodImage } from '../FoodImage';
import { DialogShell } from './DialogShell';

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
  colorScheme?: 'restaurant';
  confirmLabel?: string;
  cancelLabel?: string;
  processingLabel?: string;
  successLabel?: string;
  successDelayMs?: number;
  confirmButtonClassName?: string;
  icon?: React.ReactNode;
  returnFocus?: () => HTMLElement | null;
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
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogOpenRef = useRef(false);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (dialogOpenRef.current) return Promise.resolve(false);
    dialogOpenRef.current = true;
    setErrorMessage(null);
    setIsProcessing(false);
    setIsSuccess(false);

    return new Promise<boolean>((resolve) => {
      setDialogState({
        isOpen: true,
        options,
        resolve,
      });
    });
  }, []);

  const handleClose = (result: boolean) => {
    if (isProcessing || isSuccess) return; // Prevent closing while processing or showing brief success state
    if (dialogState?.resolve) {
      dialogState.resolve(result);
    }
    dialogOpenRef.current = false;
    setDialogState(null);
    setIsProcessing(false);
    setIsSuccess(false);
    setErrorMessage(null);
  };

  const handleConfirmAction = async () => {
    if (isProcessing || isSuccess) return;
    setErrorMessage(null);

    if (dialogState?.options.onConfirm) {
      try {
        setIsProcessing(true);
        await Promise.resolve(dialogState.options.onConfirm());
        setIsProcessing(false);
        if (dialogState.options.successLabel) {
          setIsSuccess(true);
          const delay = dialogState.options.successDelayMs ?? 450;
          await new Promise((resolve) => window.setTimeout(resolve, delay));
          setIsSuccess(false);
        }
        if (dialogState.resolve) {
          dialogState.resolve(true);
        }
        dialogOpenRef.current = false;
        setDialogState(null);
        setErrorMessage(null);
      } catch (err: any) {
        setIsProcessing(false);
        setIsSuccess(false);
        setErrorMessage(err?.message || 'Operation failed. Please try again.');
      }
    } else {
      handleClose(true);
    }
  };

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

      <DialogShell
        open={Boolean(dialogState?.isOpen)}
        onClose={() => handleClose(false)}
        labelledBy="confirm-dialog-title"
        describedBy="confirm-dialog-desc"
        closeOnBackdrop
        canClose={!isProcessing}
        trapFocus={dialogState?.options.colorScheme === 'restaurant'}
        initialFocusSelector={
          dialogState?.options.colorScheme === 'restaurant'
            ? undefined
            : '#confirm-dialog-confirm'
        }
        legacyAnimation={dialogState?.options.colorScheme !== 'restaurant'}
        returnFocus={dialogState?.options.returnFocus}
        panelClassName="max-w-[320px] px-5 pt-5 pb-4 text-center flex flex-col items-center max-h-[85dvh] overflow-y-auto touch-auto overscroll-contain"
      >
        {dialogState && (
          <>
              {/* Contextual Icon */}
              {renderIcon()}

              {/* Title */}
              <h2
                id="confirm-dialog-title"
                className={`font-display text-[17px] font-bold leading-snug tracking-tight ${
                  dialogState.options.colorScheme === 'restaurant'
                    ? 'text-[#161412]'
                    : 'text-[#172B4D]'
                }`}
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
                      <FoodImage sizes="64px"
                        src={dialogState.options.preview.imageUrl}
                        alt={dialogState.options.preview.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={`font-display font-bold text-[14px] truncate ${
                        dialogState.options.colorScheme === 'restaurant'
                          ? 'text-[#161412]'
                          : 'text-[#172B4D]'
                      }`}
                    >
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
                  id="confirm-dialog-confirm"
                  type="button"
                  disabled={isProcessing || isSuccess}
                  onClick={() => handleClose(false)}
                  className={`w-full min-h-[44px] py-2 px-3 text-[13px] font-semibold bg-slate-100 hover:bg-slate-200/80 active:scale-[0.98] rounded-xl transition-all cursor-pointer disabled:control-muted ${
                    dialogState.options.colorScheme === 'restaurant'
                      ? 'text-[#161412]'
                      : 'text-[#172B4D]'
                  }`}
                >
                  {dialogState.options.cancelLabel || 'Cancel'}
                </button>

                <button
                  type="button"
                  disabled={isProcessing || isSuccess}
                  onClick={handleConfirmAction}
                  className={`w-full min-h-[44px] py-2 px-3 text-[13px] font-semibold rounded-xl transition-all active:scale-[0.98] cursor-pointer shadow-xs disabled:control-muted flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    isSuccess
                      ? 'bg-[#087F5B] text-white'
                      : dialogState.options.confirmButtonClassName ||
                        (variant === 'destructive'
                          ? 'bg-[#D9002B] hover:bg-[#B80024] active:bg-[#99001E] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]/40 focus-visible:ring-offset-1'
                          : variant === 'warning'
                          ? 'bg-amber-700 hover:bg-amber-800 text-white'
                          : 'bg-[#087F5B] hover:bg-[#06674A] text-white')
                  }`}
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>{dialogState.options.processingLabel || 'Processing...'}</span>
                    </>
                  ) : isSuccess ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{dialogState.options.successLabel}</span>
                    </>
                  ) : (
                    <span>{dialogState.options.confirmLabel || 'Confirm'}</span>
                  )}
                </button>
              </div>
          </>
        )}
      </DialogShell>
    </ConfirmContext.Provider>
  );
};
