import React from 'react';

/**
 * Flipkart / Swiggy-inspired SaaS skeleton for the Customer QR Portal (/menu/:slug).
 */
export const CustomerMenuSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Loading restaurant menu"
    className="min-h-screen bg-[#F7F9FC] flex flex-col pb-20"
  >
    {/* Top Navigation Bar Skeleton */}
    <header className="sticky top-0 z-30 h-[54px] bg-white/90 backdrop-blur-xl border-b border-slate-200/70 px-3.5 sm:px-4">
      <div className="max-w-5xl mx-auto h-full flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-[10px] skeleton-shimmer shrink-0" />
          <div className="space-y-1.5 flex-1 max-w-[160px]">
            <div className="h-3.5 w-32 rounded-md skeleton-shimmer" />
            <div className="h-2.5 w-20 rounded-md skeleton-shimmer" />
          </div>
        </div>
        <div className="h-7 w-16 rounded-full skeleton-shimmer shrink-0" />
      </div>
    </header>

    {/* Main Content Skeleton */}
    <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">
      {/* Search Bar Skeleton */}
      <div className="h-11 w-full rounded-xl bg-white border border-slate-200/80 p-2 flex items-center gap-2.5">
        <div className="w-4 h-4 rounded-full skeleton-shimmer shrink-0" />
        <div className="h-3 w-44 rounded-md skeleton-shimmer" />
      </div>

      {/* Category Chips Skeleton */}
      <div className="flex items-center gap-2 overflow-hidden">
        {[64, 96, 84, 88, 76].map((w, idx) => (
          <div
            key={idx}
            style={{ width: `${w}px` }}
            className="h-8 rounded-full skeleton-shimmer shrink-0"
          />
        ))}
      </div>

      {/* Diet Filter Pills Skeleton */}
      <div className="h-8 w-44 rounded-lg skeleton-shimmer" />

      {/* Dish Card Grid Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white border border-slate-200/80 rounded-xl p-3 flex gap-3 justify-between items-start shadow-2xs"
          >
            <div className="flex-1 min-w-0 space-y-2 py-0.5">
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded-xs skeleton-shimmer shrink-0" />
                <div className="h-4 w-36 rounded-md skeleton-shimmer" />
              </div>
              <div className="h-3.5 w-20 rounded-md skeleton-shimmer" />
              <div className="space-y-1.5 pt-0.5">
                <div className="h-2.5 w-full rounded-md skeleton-shimmer" />
                <div className="h-2.5 w-3/4 rounded-md skeleton-shimmer" />
              </div>
            </div>

            <div className="w-[96px] sm:w-[106px] shrink-0 flex flex-col items-center">
              <div className="w-[96px] h-[84px] sm:w-[106px] sm:h-[92px] rounded-xl skeleton-shimmer" />
              <div className="-mt-3.5 h-8 w-[84px] rounded-lg skeleton-shimmer ring-2 ring-white" />
            </div>
          </div>
        ))}
      </div>
    </main>

    {/* Bottom Navigation Skeleton */}
    <nav
      aria-hidden="true"
      className="fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 backdrop-blur-xl border-t border-slate-200/70 px-4 flex items-center justify-around"
    >
      {Array.from({ length: 5 }).map((_, idx) => (
        <div key={idx} className="flex flex-col items-center gap-1">
          <div className="w-5 h-5 rounded-md skeleton-shimmer" />
          <div className="w-9 h-2 rounded-sm skeleton-shimmer" />
        </div>
      ))}
    </nav>
  </div>
);

/**
 * SaaS Dashboard skeleton for Super Admin (/super-admin*) and Restaurant Admin (/restaurant*).
 */
export const AdminWorkspaceSkeleton: React.FC<{
  colorScheme?: 'default' | 'restaurant';
}> = ({ colorScheme = 'default' }) => (
  <div
    aria-busy="true"
    aria-label="Loading workspace"
    className="min-h-screen bg-[#F7F9FC] flex"
  >
    {/* Desktop Sidebar Skeleton */}
    <aside
      className={`hidden lg:flex flex-col w-64 shrink-0 p-4 space-y-4 ${
        colorScheme === 'restaurant' ? 'bg-[#161412]' : 'bg-[#172B4D]'
      }`}
    >
      <div className="h-9 w-32 rounded-lg bg-white/10 animate-pulse" />
      <div className="flex items-center gap-3 py-2 border-y border-white/10">
        <div className="w-10 h-10 rounded-xl bg-white/15 animate-pulse shrink-0" />
        <div className="space-y-1.5 flex-1">
          <div className="h-3.5 w-28 rounded bg-white/15 animate-pulse" />
          <div className="h-2.5 w-20 rounded bg-white/10 animate-pulse" />
        </div>
      </div>
      <div className="space-y-2 pt-1">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="h-10 w-full rounded-xl bg-white/10 animate-pulse" />
        ))}
      </div>
    </aside>

    {/* Main Workspace Skeleton */}
    <div className="flex-1 min-w-0 flex flex-col">
      <header className="sticky top-0 z-30 h-16 bg-white/90 backdrop-blur-xl border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="lg:hidden w-9 h-9 rounded-lg skeleton-shimmer" />
          <div className="h-4 w-40 rounded-md skeleton-shimmer" />
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden sm:block h-9 w-28 rounded-full skeleton-shimmer" />
          <div className="h-9 w-24 rounded-full skeleton-shimmer" />
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl skeleton-shimmer shrink-0" />
            <div className="space-y-2">
              <div className="h-6 w-52 rounded-md skeleton-shimmer" />
              <div className="h-3.5 w-36 rounded-md skeleton-shimmer" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-10 w-36 rounded-full skeleton-shimmer" />
            <div className="h-10 w-32 rounded-full skeleton-shimmer" />
          </div>
        </div>

        {/* KPI Grid Skeleton */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200/80 rounded-2xl p-4 space-y-2.5 shadow-2xs"
            >
              <div className="h-3 w-24 rounded skeleton-shimmer" />
              <div className="h-6 w-16 rounded-md skeleton-shimmer" />
            </div>
          ))}
        </div>

        {/* Chart & Panel Skeletons */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200/80 rounded-2xl p-5 space-y-4">
            <div className="h-5 w-40 rounded-md skeleton-shimmer" />
            <div className="h-56 w-full rounded-xl skeleton-shimmer" />
          </div>
          <div className="lg:col-span-4 bg-white border border-slate-200/80 rounded-2xl p-5 space-y-3">
            <div className="h-5 w-32 rounded-md skeleton-shimmer" />
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-10 w-full rounded-xl skeleton-shimmer" />
            ))}
          </div>
        </div>
      </main>
    </div>
  </div>
);

/**
 * Centered login card skeleton matching AuthLoginView (/restaurant/login & /super-admin/login).
 */
export const AuthLoginSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Loading sign-in page"
    className="min-h-screen bg-[#F7F9FC] flex flex-col"
  >
    <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between">
      <div className="h-5 w-32 rounded-md skeleton-shimmer" />
      <div className="h-6 w-24 rounded-md skeleton-shimmer" />
    </header>

    <main className="flex-1 flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-8 shadow-xs space-y-5">
        <div className="space-y-2">
          <div className="h-3 w-32 rounded skeleton-shimmer" />
          <div className="h-7 w-56 rounded-md skeleton-shimmer" />
          <div className="h-3.5 w-64 rounded skeleton-shimmer" />
        </div>

        <div className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <div className="h-3 w-16 rounded skeleton-shimmer" />
            <div className="h-11 w-full rounded-lg skeleton-shimmer" />
          </div>
          <div className="space-y-1.5">
            <div className="h-3 w-20 rounded skeleton-shimmer" />
            <div className="h-11 w-full rounded-lg skeleton-shimmer" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <div className="h-4 w-28 rounded skeleton-shimmer" />
            <div className="h-4 w-28 rounded skeleton-shimmer" />
          </div>
          <div className="h-11 w-full rounded-lg skeleton-shimmer" />
        </div>
      </div>
    </main>
  </div>
);
