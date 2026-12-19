import React from 'react';

const CUSTOMER_SKELETON_SCOPED_CSS = `
@keyframes customer-skeleton-shimmer {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}
.customer-skeleton-shimmer {
  position: relative;
  overflow: hidden;
  background-color: #f1f5f9;
}
.customer-skeleton-shimmer::after {
  content: '';
  position: absolute;
  inset: 0;
  transform: translateX(-100%);
  background-image: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0,
    rgba(255, 255, 255, 0.55) 50%,
    rgba(255, 255, 255, 0) 100%
  );
  animation: customer-skeleton-shimmer 1.6s infinite;
}
@media (prefers-reduced-motion: reduce) {
  .customer-skeleton-shimmer::after {
    animation: none;
    transform: none;
    background-image: none;
  }
}
`;

export const CustomerSkeletonStyle: React.FC = () => (
  <style>{CUSTOMER_SKELETON_SCOPED_CSS}</style>
);

export const RestaurantHeaderSkeleton: React.FC = () => (
  <header
    aria-hidden="true"
    className="sticky top-0 z-30 pt-[env(safe-area-inset-top,0px)] h-[calc(54px+env(safe-area-inset-top,0px))] bg-white/90 backdrop-blur-xl border-b border-slate-200/70 px-3.5 sm:px-4"
  >
    <div className="max-w-5xl mx-auto h-[54px] flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div className="w-8 h-8 rounded-[10px] customer-skeleton-shimmer shrink-0" />
        <div className="space-y-1.5 flex-1 max-w-[170px]">
          <div className="h-3.5 w-32 max-w-full rounded-md customer-skeleton-shimmer" />
          <div className="h-2.5 w-20 rounded-md customer-skeleton-shimmer" />
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="w-8 h-8 rounded-full customer-skeleton-shimmer" />
        <div className="h-6 w-16 rounded-full customer-skeleton-shimmer" />
        <div className="hidden sm:block h-8 w-20 rounded-full customer-skeleton-shimmer" />
      </div>
    </div>
  </header>
);

export const MenuCategorySkeleton: React.FC = () => (
  <div className="space-y-2.5" aria-hidden="true">
    <CustomerSkeletonStyle />
    <div className="h-11 w-full rounded-xl bg-white border border-slate-200/80 px-3 flex items-center gap-2.5">
      <div className="w-4 h-4 rounded-full customer-skeleton-shimmer shrink-0" />
      <div className="h-3 w-44 max-w-[70%] rounded-md customer-skeleton-shimmer" />
    </div>
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 overflow-hidden">
        {[60, 92, 80, 96, 72].map((w, idx) => (
          <div
            key={idx}
            style={{ width: `${w}px` }}
            className="h-9 rounded-lg customer-skeleton-shimmer shrink-0"
          />
        ))}
      </div>
      <div className="h-9 w-40 rounded-lg customer-skeleton-shimmer shrink-0" />
    </div>
  </div>
);

export const MenuItemSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div
    className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3"
    aria-busy="true"
    aria-label="Loading menu items"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="bg-white border border-slate-200/80 rounded-xl p-3 flex gap-3 justify-between items-start shadow-2xs"
      >
        <div className="flex-1 min-w-0 space-y-2 py-0.5">
          <div className="flex items-center gap-1.5">
            <div className="w-3.5 h-3.5 rounded-xs customer-skeleton-shimmer shrink-0" />
            <div className="h-4 w-36 max-w-[80%] rounded-md customer-skeleton-shimmer" />
          </div>
          <div className="h-3.5 w-20 rounded-md customer-skeleton-shimmer" />
          <div className="space-y-1.5 pt-0.5">
            <div className="h-2.5 w-full rounded-md customer-skeleton-shimmer" />
            <div className="h-2.5 w-3/4 rounded-md customer-skeleton-shimmer" />
          </div>
        </div>

        <div className="w-[96px] sm:w-[106px] shrink-0 flex flex-col items-center">
          <div className="w-[96px] h-[84px] sm:w-[106px] sm:h-[92px] rounded-xl customer-skeleton-shimmer" />
          <div className="-mt-3.5 h-8 w-[84px] sm:w-[90px] rounded-lg customer-skeleton-shimmer ring-2 ring-white" />
        </div>
      </div>
    ))}
  </div>
);

export const CartSkeleton: React.FC = () => (
  <div
    className="grid grid-cols-1 lg:grid-cols-12 gap-5"
    aria-busy="true"
    aria-label="Loading cart"
  >
    <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-3.5">
      <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="h-5 w-28 rounded-md customer-skeleton-shimmer" />
          <div className="h-3 w-40 rounded-md customer-skeleton-shimmer" />
        </div>
        <div className="h-4 w-24 rounded-md customer-skeleton-shimmer" />
      </div>

      {Array.from({ length: 2 }).map((_, idx) => (
        <div
          key={idx}
          className="bg-slate-50/90 border border-slate-200/70 rounded-[22px] p-3.5 sm:p-4 space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="w-[68px] h-[68px] sm:w-[74px] sm:h-[74px] rounded-[18px] customer-skeleton-shimmer shrink-0" />
            <div className="flex-1 min-w-0 space-y-2 pt-0.5">
              <div className="h-4 w-44 max-w-[85%] rounded-md customer-skeleton-shimmer" />
              <div className="h-3 w-20 rounded-md customer-skeleton-shimmer" />
              <div className="h-2.5 w-32 rounded-md customer-skeleton-shimmer" />
            </div>
          </div>
          <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between">
            <div className="h-9 w-28 rounded-2xl customer-skeleton-shimmer" />
            <div className="space-y-1 text-right">
              <div className="h-2.5 w-14 rounded customer-skeleton-shimmer ml-auto" />
              <div className="h-4 w-16 rounded-md customer-skeleton-shimmer ml-auto" />
            </div>
          </div>
        </div>
      ))}
    </div>

    <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-[24px] p-4 sm:p-5 space-y-4 self-start">
      <div className="space-y-1.5">
        <div className="h-4 w-44 rounded-md customer-skeleton-shimmer" />
        <div className="h-3 w-36 rounded-md customer-skeleton-shimmer" />
      </div>
      <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3.5 space-y-2.5">
        <div className="flex justify-between">
          <div className="h-3 w-24 rounded customer-skeleton-shimmer" />
          <div className="h-3 w-14 rounded customer-skeleton-shimmer" />
        </div>
        <div className="flex justify-between">
          <div className="h-3 w-16 rounded customer-skeleton-shimmer" />
          <div className="h-3 w-12 rounded customer-skeleton-shimmer" />
        </div>
        <div className="flex justify-between pt-2 border-t border-slate-200/70">
          <div className="h-4 w-24 rounded customer-skeleton-shimmer" />
          <div className="h-4 w-16 rounded customer-skeleton-shimmer" />
        </div>
      </div>
      <div className="h-24 w-full rounded-2xl customer-skeleton-shimmer" />
      <div className="h-12 w-full rounded-xl customer-skeleton-shimmer" />
    </div>
  </div>
);

export const OrderConfirmationSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="bg-white border border-slate-200/80 rounded-2xl p-4 flex items-start gap-3 shadow-2xs"
  >
    <div className="w-8 h-8 rounded-full customer-skeleton-shimmer shrink-0 mt-0.5" />
    <div className="flex-1 min-w-0 space-y-2">
      <div className="h-4 w-48 max-w-[85%] rounded-md customer-skeleton-shimmer" />
      <div className="h-3 w-64 max-w-full rounded-md customer-skeleton-shimmer" />
    </div>
  </div>
);

export const OrderProgressSkeleton: React.FC = () => (
  <div className="space-y-4 py-1" aria-hidden="true">
    {Array.from({ length: 5 }).map((_, idx) => (
      <div key={idx} className="flex items-start gap-3">
        <div className="flex flex-col items-center shrink-0">
          <div className="w-7 h-7 rounded-full customer-skeleton-shimmer" />
          {idx < 4 && <div className="w-0.5 h-6 bg-slate-100 mt-1 rounded-full" />}
        </div>
        <div className="flex-1 min-w-0 flex items-start justify-between gap-2 pt-0.5">
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-28 rounded-md customer-skeleton-shimmer" />
            <div className="h-2.5 w-44 max-w-[90%] rounded-md customer-skeleton-shimmer" />
          </div>
          <div className="h-2.5 w-12 rounded-md customer-skeleton-shimmer shrink-0" />
        </div>
      </div>
    ))}
  </div>
);

export const OrderSummarySkeleton: React.FC = () => (
  <div className="pt-3.5 border-t border-slate-100 space-y-2.5" aria-hidden="true">
    {Array.from({ length: 2 }).map((_, idx) => (
      <div key={idx} className="flex items-center justify-between gap-3">
        <div className="h-3.5 w-40 max-w-[65%] rounded-md customer-skeleton-shimmer" />
        <div className="h-3.5 w-14 rounded-md customer-skeleton-shimmer shrink-0" />
      </div>
    ))}
    <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
      <div className="h-4 w-28 rounded-md customer-skeleton-shimmer" />
      <div className="h-4 w-16 rounded-md customer-skeleton-shimmer" />
    </div>
  </div>
);

export const OrderTrackingSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Loading your order tracking details"
    role="status"
    className="space-y-4 max-w-2xl mx-auto"
  >
    <span className="sr-only">Loading your orders and live kitchen status...</span>
    <CustomerSkeletonStyle />

    <div className="flex items-end justify-between pt-1">
      <div className="space-y-1.5">
        <div className="h-6 w-32 rounded-md customer-skeleton-shimmer" />
        <div className="h-3 w-44 rounded-md customer-skeleton-shimmer" />
      </div>
      <div className="h-8 w-24 rounded-full customer-skeleton-shimmer" />
    </div>

    {/* Order Selector Pills Skeleton */}
    <div className="flex items-center gap-2 overflow-hidden">
      <div className="h-10 w-32 rounded-xl customer-skeleton-shimmer shrink-0" />
      <div className="h-10 w-32 rounded-xl customer-skeleton-shimmer shrink-0" />
    </div>

    <OrderConfirmationSkeleton />

    {/* Primary Order Tracking Card Skeleton */}
    <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-5 shadow-2xs">
      <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl customer-skeleton-shimmer shrink-0" />
          <div className="space-y-2 flex-1 min-w-0">
            <div className="h-4 w-28 rounded-md customer-skeleton-shimmer" />
            <div className="h-3 w-44 max-w-full rounded-md customer-skeleton-shimmer" />
            <div className="h-3 w-36 max-w-full rounded-md customer-skeleton-shimmer" />
          </div>
        </div>
        <div className="space-y-1.5 shrink-0 flex flex-col items-end">
          <div className="h-6 w-20 rounded-full customer-skeleton-shimmer" />
          <div className="h-3 w-16 rounded-md customer-skeleton-shimmer" />
        </div>
      </div>

      {/* Status Banner Skeleton */}
      <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3.5 space-y-1.5">
        <div className="h-4 w-48 max-w-[85%] rounded-md customer-skeleton-shimmer" />
        <div className="h-3 w-64 max-w-full rounded-md customer-skeleton-shimmer" />
      </div>

      <OrderProgressSkeleton />
      <OrderSummarySkeleton />
    </div>
  </div>
);

export const CustomerPageSkeleton: React.FC<{
  variant?: 'menu' | 'cart' | 'orders';
  tableLabel?: string;
}> = ({ variant = 'menu', tableLabel }) => (
  <div
    aria-busy="true"
    aria-label={tableLabel ? `Loading Table ${tableLabel}` : 'Loading customer ordering portal'}
    role="status"
    className="min-h-screen bg-[#F7F9FC] flex flex-col pb-20"
  >
    <span className="sr-only">
      {tableLabel ? `Loading menu and session for Table ${tableLabel}` : 'Loading Buffet QR menu'}
    </span>
    <CustomerSkeletonStyle />

    <RestaurantHeaderSkeleton />

    <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-4 py-3.5 sm:py-4 space-y-3.5">
      {variant === 'orders' ? (
        <OrderTrackingSkeleton />
      ) : variant === 'cart' ? (
        <CartSkeleton />
      ) : (
        <>
          <MenuCategorySkeleton />
          <MenuItemSkeleton count={6} />
        </>
      )}
    </main>

    <nav
      aria-hidden="true"
      className="fixed bottom-0 inset-x-0 z-30 min-h-[56px] h-[calc(56px+env(safe-area-inset-bottom,0px))] pb-[env(safe-area-inset-bottom,0px)] bg-white/95 backdrop-blur-xl border-t border-slate-200/70 px-4 flex items-center justify-around"
    >
      {Array.from({ length: 5 }).map((_, idx) => (
        <div key={idx} className="flex flex-col items-center gap-1">
          <div className="w-5 h-5 rounded-md customer-skeleton-shimmer" />
          <div className="w-9 h-2 rounded-sm customer-skeleton-shimmer" />
        </div>
      ))}
    </nav>
  </div>
);
