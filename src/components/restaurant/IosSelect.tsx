import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronsUpDown } from 'lucide-react';

export interface IosSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface IosSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: ReadonlyArray<IosSelectOption>;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export const IosSelect: React.FC<IosSelectProps> = ({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = 'Select...',
  disabled = false,
  size = 'md',
  className = '',
}) => {
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  }>({ top: 0, left: 0, width: 180, openUpward: false });

  const selectedOption = options.find((opt) => opt.value === value);

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const estimatedMenuHeight = Math.min(260, options.length * 40 + 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight;
    setCoords({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 168) - 8)),
      width: Math.max(rect.width, 160),
      openUpward,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, options.length]);

  const sizeClasses =
    size === 'xs'
      ? 'h-7 px-2 text-[11px] rounded-lg gap-1'
      : size === 'sm'
        ? 'h-9 px-2.5 text-xs rounded-lg gap-1.5'
        : 'h-10 px-3 text-sm rounded-xl gap-2';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => {
          if (disabled) return;
          updatePosition();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex items-center justify-between w-full bg-white border border-slate-200 text-[#161412] font-medium hover:border-slate-300 focus:outline-none focus:border-[#087F5B] focus:ring-2 focus:ring-[#087F5B]/15 active:scale-[0.99] disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed transition-all cursor-pointer select-none shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${sizeClasses} ${className}`}
      >
        <span className="truncate text-left">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronsUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel || placeholder}
                initial={{ opacity: 0, scale: 0.96, y: coords.openUpward ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: coords.openUpward ? 4 : -4 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'fixed',
                  top: coords.openUpward ? undefined : coords.top,
                  bottom: coords.openUpward ? window.innerHeight - coords.top : undefined,
                  left: coords.left,
                  width: coords.width,
                  zIndex: 120,
                }}
                className="max-h-64 overflow-y-auto bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-xl shadow-[0_14px_38px_-10px_rgba(15,23,42,0.22)] p-1 select-none"
              >
                {options.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onClick={() => {
                        if (opt.disabled) return;
                        onChange(opt.value);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className={`w-full px-2.5 py-2 rounded-lg text-left text-[13px] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-[#087F5B]/10 text-[#087F5B] font-semibold'
                          : 'text-[#161412] hover:bg-slate-100/80 font-medium'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isSelected && <Check className="w-4 h-4 text-[#087F5B] shrink-0" />}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
