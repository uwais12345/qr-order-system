import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  MoreVertical,
  Share,
  Smartphone,
} from 'lucide-react';
import type { PwaInstallGuide, PwaInstallStatus } from '../../hooks/usePwaInstall';
import {
  dropdownVariants,
  modalBackdropVariants,
  modalPanelVariants,
} from '../common/motionTokens';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface CustomerOverflowMenuProps {
  installStatus: PwaInstallStatus;
  isIosSafari: boolean;
  installGuide: PwaInstallGuide;
  installError: string | null;
  onInstallClick: () => void;
  onOpenOrders?: () => void;
  showIosGuide: boolean;
  onCloseIosGuide: () => void;
  showUnsupportedInfo: boolean;
  onCloseUnsupportedInfo: () => void;
  onClearInstallError: () => void;
}

export const CustomerOverflowMenu: React.FC<CustomerOverflowMenuProps> = ({
  installStatus,
  isIosSafari,
  installGuide,
  installError,
  onInstallClick,
  onOpenOrders,
  showIosGuide,
  onCloseIosGuide,
  showUnsupportedInfo,
  onCloseUnsupportedInfo,
  onClearInstallError,
}) => {
  const [open, setOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  useBodyScrollLock(showIosGuide || showUnsupportedInfo);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const canInstall = installStatus === 'prompt-ready' || installStatus === 'ios-manual';

  return (
    <>
      <div className="relative" ref={menuContainerRef}>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label="More options"
          aria-expanded={open}
          aria-haspopup="menu"
          className="w-9 h-9 inline-flex items-center justify-center rounded-full text-slate-600 hover:text-[#172B4D] hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              role="menu"
              aria-label="Customer menu actions"
              variants={dropdownVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="absolute right-0 mt-2 w-56 bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-2xl shadow-[0_16px_40px_-10px_rgba(15,23,42,0.18)] py-1.5 z-50 origin-top-right"
            >
              {/* Install App / Installed Status */}
              {installStatus === 'installed' ? (
                <div
                  role="menuitem"
                  className="px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-[#087F5B] bg-emerald-50/70 mx-1.5 rounded-xl mb-1"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>App Installed</span>
                </div>
              ) : installStatus === 'install-pending' ? (
                <div
                  role="menuitem"
                  className="px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-slate-600 mx-1.5 rounded-xl mb-1"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Installation in progress</span>
                </div>
              ) : canInstall ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onInstallClick();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[13px] font-semibold text-[#172B4D] hover:bg-slate-100/80 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#087F5B] shrink-0" />
                  <span>Install App</span>
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onInstallClick();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[13px] font-medium text-slate-600 hover:bg-slate-100/80 transition-colors cursor-pointer"
                >
                  <Smartphone className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Installation help</span>
                </button>
              )}

              {/* My Orders */}
              {onOpenOrders && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onOpenOrders();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[13px] font-medium text-slate-700 hover:bg-slate-100/80 transition-colors cursor-pointer"
                >
                  <ClipboardList className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>My Table Orders</span>
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Render modals via Portal on document.body so sticky/backdrop-blur header never traps fixed positioning */}
      {typeof document !== 'undefined' &&
        createPortal(
          <>
            {/* Simple iOS-Style Install Sheet */}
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

                    {/* App Icon */}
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
                      Keep Buffet QR close for quick access to menus and live order tracking.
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
            </AnimatePresence>
          </>,
          document.body
        )}
    </>
  );
};
