import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface SmartScrollTabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  dotClassName?: string;
}

interface SmartScrollTabsProps<T extends string = string> {
  items: ReadonlyArray<SmartScrollTabItem<T>>;
  selectedId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  className?: string;
}

export function SmartScrollTabs<T extends string = string>({
  items,
  selectedId,
  onSelect,
  ariaLabel,
  className = '',
}: SmartScrollTabsProps<T>) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollIndicators = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll - el.scrollLeft > 4);
  }, []);

  const ensureTabVisible = useCallback((id: T) => {
    const container = scrollerRef.current;
    const tab = tabRefs.current[id];
    if (!container || !tab) return;

    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
    if (maxScroll <= 0) {
      updateScrollIndicators();
      return;
    }

    const tabLeft = tab.offsetLeft;
    const tabRight = tabLeft + tab.offsetWidth;
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + container.clientWidth;

    if (tabLeft >= viewLeft + 8 && tabRight <= viewRight - 8) {
      return;
    }

    const desiredLeft = tabLeft - container.clientWidth / 2 + tab.offsetWidth / 2;
    const clampedLeft = Math.max(0, Math.min(maxScroll, desiredLeft));

    container.scrollTo({
      left: clampedLeft,
      behavior: 'smooth',
    });
  }, [updateScrollIndicators]);

  // Only scroll when the newly selected tab is clipped outside the visible tab bar
  useEffect(() => {
    ensureTabVisible(selectedId);
  }, [selectedId, ensureTabVisible]);

  // Keep overflow indicators accurate on mount and resize
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    updateScrollIndicators();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        updateScrollIndicators();
      });
      ro.observe(el);
    }
    window.addEventListener('resize', updateScrollIndicators);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollIndicators);
    };
  }, [items.length, updateScrollIndicators]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    if (el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const scrollByStep = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(140, Math.round(el.clientWidth * 0.55));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <div className={`relative flex items-center min-w-0 max-w-full ${className}`}>
      {/* Left overflow fade + scroll button */}
      {canScrollLeft && (
        <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center bg-gradient-to-r from-[#EFF3F8] via-[#EFF3F8]/90 to-transparent pr-4">
          <button
            type="button"
            onClick={() => scrollByStep(-1)}
            aria-label="Scroll tabs left"
            className="w-7 h-7 rounded-full bg-white border border-slate-300 shadow-xs flex items-center justify-center text-slate-600 hover:text-[#172B4D] hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        ref={scrollerRef}
        role="tablist"
        aria-label={ariaLabel}
        onScroll={updateScrollIndicators}
        onWheel={handleWheel}
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth py-0.5 px-0.5 w-full touch-pan-x"
      >
        {items.map((item) => {
          const active = selectedId === item.id;
          return (
            <button
              key={item.id}
              ref={(node) => {
                tabRefs.current[item.id] = node;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(item.id)}
              className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                active
                  ? 'bg-[#172B4D] text-white border-[#172B4D] shadow-2xs'
                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50 hover:text-[#172B4D]'
              }`}
            >
              {item.dotClassName && (
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full ${
                    active && !item.dotClassName.includes('amber')
                      ? 'bg-white/85'
                      : item.dotClassName
                  }`}
                />
              )}
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded ${
                    active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Right overflow fade + scroll button */}
      {canScrollRight && (
        <div className="absolute right-0 top-0 bottom-0 z-10 flex items-center bg-gradient-to-l from-[#EFF3F8] via-[#EFF3F8]/90 to-transparent pl-4">
          <button
            type="button"
            onClick={() => scrollByStep(1)}
            aria-label="Scroll tabs right"
            className="w-7 h-7 rounded-full bg-white border border-slate-300 shadow-xs flex items-center justify-center text-slate-600 hover:text-[#172B4D] hover:bg-slate-50 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
