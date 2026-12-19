import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import type { PwaInstallGuide, PwaInstallStatus } from '../../hooks/usePwaInstall';
import { modalBackdropVariants } from '../common/motionTokens';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface PostOrderInstallPromptProps {
  visible: boolean;
  installStatus: PwaInstallStatus;
  isIosSafari: boolean;
  installGuide: PwaInstallGuide;
  installError: string | null;
  onInstallClick: () => void;
  onDismiss: () => void;
  showIosGuide: boolean;
  onCloseIosGuide: () => void;
  showUnsupportedInfo: boolean;
  onCloseUnsupportedInfo: () => void;
  onClearInstallError: () => void;
}

export const PostOrderInstallPrompt: React.FC<PostOrderInstallPromptProps> = ({
  visible,
  installStatus,
  isIosSafari,
  installGuide,
  installError,
  onInstallClick,
  onDismiss,
  showIosGuide,
  onCloseIosGuide,
  showUnsupportedInfo,
  onCloseUnsupportedInfo,
  onClearInstallError,
}) => {
  useBodyScrollLock(showIosGuide || showUnsupportedInfo);

  const isInstalled = installStatus === 'installed';

  return (
    <>
      <AnimatePresence>
        {visible &&
          !isInstalled &&
          installStatus !== 'unsupported' &&
          installStatus !== 'install-pending' && (
            <motion.section
              initial={{ opacity: 0, y: 8, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.985 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              aria-label="Install Buffet QR app recommendation"
              className="relative bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-[0_6px_24px_-8px_rgba(23,43,77,0.10)] flex items-center gap-3.5"
            >
              <img
                src="/icons/icon-192.png"
                alt="Buffet QR App"
                className="w-11 h-11 rounded-[12px] shadow-xs ring-1 ring-black/[0.06] shrink-0 object-cover"
              />

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-display text-[13.5px] sm:text-sm font-bold text-[#172B4D] leading-tight truncate">
                    Install Buffet QR App
                  </h3>
                </div>
                <p className="text-[11.5px] sm:text-xs text-slate-500 mt-0.5 leading-snug line-clamp-2">
                  Add to your home screen for live order tracking &amp; instant one-tap ordering.
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onInstallClick}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-full bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.97] text-white text-xs font-semibold shadow-xs transition-all cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{installStatus === 'prompt-ready' ? 'Install' : 'How to install'}</span>
                </button>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Dismiss install recommendation"
                  className="w-8 h-8 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.section>
          )}
      </AnimatePresence>

      {/* Portal sheet for iOS Safari / browsers without native beforeinstallprompt */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {(showIosGuide || showUnsupportedInfo) && (
              <motion.div
                variants={modalBackdropVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="fixed inset-0 z-[100] bg-slate-900/45 backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4 select-none overscroll-contain touch-none"
                role="dialog"
                aria-modal="true"
                aria-labelledby="pwa-install-title"
                onClick={() => {
                  onCloseIosGuide();
                  onCloseUnsupportedInfo();
                  onClearInstallError();
                }}
              >
                <motion.div
                  initial={{ y: '100%', opacity: 0.6 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: '100%', opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full sm:max-w-[380px] bg-white/98 backdrop-blur-2xl border-t sm:border border-slate-200/80 rounded-t-[28px] sm:rounded-[26px] shadow-[0_-10px_40px_rgba(15,23,42,0.18)] sm:shadow-2xl px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] sm:p-6 text-center flex flex-col items-center touch-auto overscroll-contain"
                >
                  <div
                    className="w-10 h-1 rounded-full bg-slate-300/80 mb-4 sm:hidden shrink-0"
                    aria-hidden="true"
                  />

                  <img
                    src="/icons/icon-192.png"
                    alt="Buffet QR App Icon"
                    className="w-14 h-14 rounded-[16px] shadow-md ring-1 ring-black/5 mb-3"
                  />

                  <h2
                    id="pwa-install-title"
                    className="font-serif text-[20px] font-bold text-[#172B4D] leading-snug"
                  >
                    {installGuide.title}
                  </h2>
                  <p className="mt-1.5 text-[13px] text-slate-500 leading-relaxed max-w-[270px]">
                    Keep Buffet QR close for quick access to this restaurant&apos;s menu and live order tracking.
                  </p>

                  <div className="mt-4 w-full bg-[#F2F2F7] rounded-2xl px-3.5 py-2.5 text-[12px] text-slate-600 flex items-center justify-center gap-1.5">
                    {isIosSafari ? (
                      <>
                        <Share className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
                        <span>{installGuide.instructions}</span>
                      </>
                    ) : (
                      <>
                        <Smartphone className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
                        <span>{installGuide.instructions}</span>
                      </>
                    )}
                  </div>
                  {installError && (
                    <p role="alert" className="mt-3 w-full rounded-lg bg-amber-50 px-3 py-2 text-left text-xs text-amber-900">
                      {installError}
                    </p>
                  )}

                  <div className="mt-5 w-full grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onCloseIosGuide();
                        onCloseUnsupportedInfo();
                        onClearInstallError();
                      }}
                      className="w-full min-h-[48px] py-2.5 px-4 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/80 active:scale-[0.98] rounded-xl transition-all cursor-pointer"
                    >
                      Not Now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCloseIosGuide();
                        onCloseUnsupportedInfo();
                        onClearInstallError();
                      }}
                      className="w-full min-h-[48px] py-2.5 px-4 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.98] rounded-xl transition-all cursor-pointer shadow-sm"
                    >
                      Got It
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
