import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BarChart3,
  ChefHat,
  ClipboardList,
  CreditCard,
  Grid2x2,
  LayoutDashboard,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Receipt,
  RefreshCw,
  Settings,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { RestaurantBrandAvatar } from '../../components/RestaurantBrandAvatar';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import {
  computeSubscriptionValidity,
  isRestaurantOrderingAvailable,
} from '../../domain/serveqrLogic';
import type { Restaurant } from '../../domain/types';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

export type RestaurantSection =
  | 'dashboard'
  | 'menu'
  | 'tables'
  | 'qr'
  | 'orders'
  | 'kds'
  | 'billing'
  | 'reports'
  | 'subscription'
  | 'settings';

interface RestaurantLayoutProps {
  restaurant: Restaurant;
  activeSection: RestaurantSection;
  pendingOrdersCount: number;
  staffRole?: 'OWNER' | 'KITCHEN';
  backendMode?: boolean;
  backendSyncing?: boolean;
  backendError?: string | null;
  onRefresh?: () => void;
  onDismissError?: () => void;
  onSelectSection: (section: RestaurantSection) => void;
  onLogout: () => void;
  onGoHome: () => void;
  children: React.ReactNode;
}

const KITCHEN_ALLOWED_SECTIONS: RestaurantSection[] = ['kds', 'orders', 'menu'];

interface NavItem {
  id: RestaurantSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const OWNER_NAV_GROUPS: Array<{
  title: string;
  items: NavItem[];
}> = [
  {
    title: 'OVERVIEW',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'RESTAURANT MANAGEMENT',
    items: [
      { id: 'menu', label: 'Menu Management', icon: UtensilsCrossed },
      { id: 'tables', label: 'Table Management', icon: Grid2x2 },
      { id: 'qr', label: 'QR Management', icon: QrCode },
    ],
  },
  {
    title: 'OPERATIONS',
    items: [
      { id: 'orders', label: 'Orders', icon: ClipboardList },
      { id: 'kds', label: 'Kitchen Display', icon: ChefHat },
      { id: 'billing', label: 'Billing & Cashier', icon: Receipt },
    ],
  },
  {
    title: 'BUSINESS',
    items: [
      { id: 'reports', label: 'Reports', icon: BarChart3 },
      { id: 'subscription', label: 'My Plan', icon: CreditCard },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const OWNER_NAV: NavItem[] = OWNER_NAV_GROUPS.flatMap((group) => group.items);

export const RestaurantLayout: React.FC<RestaurantLayoutProps> = ({
  restaurant,
  activeSection,
  pendingOrdersCount,
  staffRole = 'OWNER',
  backendMode = false,
  backendSyncing = false,
  backendError = null,
  onRefresh,
  onDismissError,
  onSelectSection,
  onLogout,
  onGoHome,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('serveqr_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  useBodyScrollLock(mobileMenuOpen || signOutConfirmOpen);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        if (next) sessionStorage.setItem('serveqr_sidebar_collapsed', '1');
        else sessionStorage.removeItem('serveqr_sidebar_collapsed');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const FULLSCREEN_KEY = 'serveqr_prefer_fullscreen';
    const syncFullscreen = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      try {
        if (active) {
          sessionStorage.setItem(FULLSCREEN_KEY, '1');
        }
      } catch {
        // Ignore storage errors
      }
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);

    // If user was in fullscreen before refresh, try restoring or re-enter on first gesture
    let cleanupGesture: (() => void) | undefined;
    try {
      if (sessionStorage.getItem(FULLSCREEN_KEY) === '1' && !document.fullscreenElement) {
        const tryEnter = () => {
          if (document.fullscreenElement) {
            cleanupGesture?.();
            return;
          }
          document.documentElement
            .requestFullscreen()
            .then(() => {
              cleanupGesture?.();
            })
            .catch(() => {
              // Browser requires a user gesture after reload
            });
        };
        const onGesture = () => {
          tryEnter();
        };
        window.addEventListener('pointerdown', onGesture, { once: true, capture: true });
        window.addEventListener('keydown', onGesture, { once: true, capture: true });
        cleanupGesture = () => {
          window.removeEventListener('pointerdown', onGesture, { capture: true });
          window.removeEventListener('keydown', onGesture, { capture: true });
        };
      }
    } catch {
      // Ignore storage errors
    }

    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      cleanupGesture?.();
    };
  }, []);

  const toggleFullscreen = async () => {
    const FULLSCREEN_KEY = 'serveqr_prefer_fullscreen';
    try {
      if (document.fullscreenElement) {
        sessionStorage.removeItem(FULLSCREEN_KEY);
        await document.exitFullscreen();
      } else {
        sessionStorage.setItem(FULLSCREEN_KEY, '1');
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore browser-blocked fullscreen requests
    }
  };

  useEffect(() => {
    if (!mobileMenuOpen && !signOutConfirmOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (signOutConfirmOpen && !isSigningOut) {
        setSignOutConfirmOpen(false);
        return;
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen, signOutConfirmOpen, isSigningOut]);

  const handleConfirmSignOut = () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setSignOutConfirmOpen(false);
    setMobileMenuOpen(false);
    onLogout();
  };

  const visibleGroups = OWNER_NAV_GROUPS.map((group) => ({
    ...group,
    items:
      staffRole === 'KITCHEN'
        ? group.items.filter((n) => KITCHEN_ALLOWED_SECTIONS.includes(n.id))
        : group.items,
  })).filter((group) => group.items.length > 0);

  const visibleNav = visibleGroups.flatMap((group) => group.items);

  const activeNavLabel =
    visibleNav.find((n) => n.id === activeSection)?.label ??
    OWNER_NAV.find((n) => n.id === activeSection)?.label ??
    'Dashboard';

  const validity = computeSubscriptionValidity(
    restaurant.subscriptionStatus,
    restaurant.subscriptionExpiryDate
  );
  const orderingActive = isRestaurantOrderingAvailable(restaurant);

  const renderSidebar = () => (
    <div className="flex flex-col h-full min-h-0">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
        <button
          type="button"
          onClick={onGoHome}
          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md"
          aria-label="ServeQR Home"
        >
          <ServeQRLogo variant="light" size="sm" />
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-2 text-slate-300 hover:text-white cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Restaurant Brand Indicator with Uploaded Logo */}
      <div className="px-5 py-3.5 border-b border-white/10 flex items-center gap-3">
        <RestaurantBrandAvatar restaurant={restaurant} size="md" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white truncate">{restaurant.name}</p>
          <p className="text-[11px] text-emerald-300 truncate">
            {restaurant.branches[0]?.name ?? restaurant.city}
          </p>
        </div>
      </div>

      <nav aria-label="Restaurant Owner Sidebar" className="flex-1 min-h-0 px-3 py-2.5 overflow-y-auto overscroll-contain no-scrollbar">
        {visibleGroups.map((group, groupIndex) => (
          <div
            key={group.title}
            className={groupIndex > 0 ? 'pt-2.5 mt-2.5 border-t border-white/10' : ''}
          >
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400/80 select-none">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[40px] rounded-xl text-[13px] font-medium transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#087F5B] text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {(item.id === 'kds' || item.id === 'orders') && pendingOrdersCount > 0 && (
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          active ? 'text-emerald-100' : 'text-amber-300'
                        }`}
                      >
                        {pendingOrdersCount}
                      </span>
                    )}
                    {item.id === 'subscription' && !orderingActive && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-500/25 text-red-200">
                        {validity.effectiveStatus}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-white/10 safe-pb">
        <div className="px-3.5 pb-2 text-xs text-slate-400 truncate">
          {restaurant.ownerName} · {restaurant.id}
        </div>
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setSignOutConfirmOpen(true);
          }}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-slate-300 hover:bg-white/8 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen min-h-[100dvh] bg-[#EFF3F8] flex overflow-x-clip">
      <aside
        aria-hidden={sidebarCollapsed}
        className={`hidden lg:flex lg:flex-col shrink-0 bg-[#172B4D] text-white sticky top-0 self-start h-screen h-[100dvh] no-print transition-[width] duration-200 ease-out overflow-hidden ${
          sidebarCollapsed ? 'lg:w-0' : 'lg:w-64'
        }`}
      >
        <div className="w-64 h-full flex flex-col shrink-0">{renderSidebar()}</div>
      </aside>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-sidebar-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 lg:hidden no-print overflow-hidden overscroll-contain"
          >
            <button
              type="button"
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] cursor-pointer"
              aria-label="Close sidebar overlay"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 left-0 z-10 w-64 max-w-[85vw] bg-[#172B4D] text-white h-full shadow-2xl overflow-y-auto overscroll-contain no-scrollbar"
            >
              {renderSidebar()}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {signOutConfirmOpen && (
          <motion.div
            key="signout-confirm-dialog"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="signout-dialog-title"
            aria-describedby="signout-dialog-desc"
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 no-print overscroll-contain"
          >
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-[4px]"
              onClick={() => {
                if (!isSigningOut) setSignOutConfirmOpen(false);
              }}
            />
            <motion.div
              initial={{ opacity: 0, scale: 1.06 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-[300px] bg-white/95 backdrop-blur-2xl border border-slate-200/80 rounded-2xl shadow-2xl px-5 pt-5 pb-4 text-center"
            >
              <h2
                id="signout-dialog-title"
                className="font-display text-[17px] font-bold text-[#172B4D] tracking-tight"
              >
                Sign Out?
              </h2>
              <p
                id="signout-dialog-desc"
                className="mt-1.5 text-[13px] text-slate-600 leading-relaxed"
              >
                Are you sure you want to sign out of your account?
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => setSignOutConfirmOpen(false)}
                  className="h-10 px-3 text-[13px] font-semibold text-[#172B4D] bg-slate-100 hover:bg-slate-200/80 active:scale-[0.98] rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={handleConfirmSignOut}
                  className="h-10 px-3 text-[13px] font-semibold text-white bg-[#FF0033] hover:bg-[#D9002B] active:bg-[#B80024] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]/40 focus-visible:ring-offset-1 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  Sign Out
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xl border-b border-slate-300 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-[#172B4D] cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
              aria-label="Open restaurant menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? 'Show Sidebar' : 'Hide Sidebar'}
              aria-label={sidebarCollapsed ? 'Show navigation sidebar' : 'Hide navigation sidebar'}
              className="hidden lg:inline-flex items-center justify-center w-9 h-9 text-[#172B4D] bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] rounded-lg transition-all cursor-pointer shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4 text-[#087F5B]" />
              ) : (
                <PanelLeftClose className="w-4 h-4 text-slate-600" />
              )}
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline truncate">{restaurant.name}</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-bold text-[#172B4D] truncate">{activeNavLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {backendMode && onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={backendSyncing}
                aria-label="Sync workspace data with server"
                className="inline-flex items-center gap-1.5 px-3 h-9 text-xs font-semibold text-[#172B4D] bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60 rounded-lg transition-all whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#087F5B] ${backendSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{backendSyncing ? 'Syncing...' : 'Sync'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectSection('kds')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-[#172B4D] bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] rounded-lg transition-all whitespace-nowrap cursor-pointer"
            >
              <ChefHat className="w-4 h-4 text-[#087F5B]" />
              Kitchen Display
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              aria-label={isFullscreen ? 'Exit fullscreen mode' : 'Enter fullscreen mode'}
              className="inline-flex items-center justify-center w-9 h-9 text-[#172B4D] bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] rounded-lg transition-all cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4 text-[#087F5B]" />
              ) : (
                <Maximize2 className="w-4 h-4 text-slate-600" />
              )}
            </button>
          </div>
        </header>

        {backendMode && backendError && (
          <div
            role="alert"
            className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-950 no-print"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="truncate font-medium">Server sync error: {backendError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer"
                >
                  Retry
                </button>
              )}
              {onDismissError && (
                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="Dismiss server error"
                  className="p-1 text-amber-700 hover:text-amber-950 cursor-pointer rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Inactive Subscription Banner — Restaurant Admin retains full dashboard/reports/orders visibility while new QR orders are paused */}
        {!orderingActive && (
          <div
            role="alert"
            className="bg-red-50 border-b border-red-200 px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 no-print"
          >
            <div className="flex items-start sm:items-center gap-2.5 text-xs text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                <strong>Subscription {validity.effectiveStatus}:</strong> New customer QR orders
                are temporarily disabled. You can still view historical orders, reports, and
                subscription details.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectSection('subscription')}
              className="text-xs font-bold text-red-700 hover:text-red-900 underline self-start sm:self-auto cursor-pointer whitespace-nowrap"
            >
              View My Plan
            </button>
          </div>
        )}

        <main
          className={`flex-1 p-4 sm:p-6 lg:p-8 w-full mx-auto min-w-0 ${
            sidebarCollapsed ? 'max-w-full' : 'max-w-7xl'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
};
