import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CreditCard,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { PwaInstallAction } from '../../components/pwa/PwaRuntime';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { ADMIN_BTN_PRIMARY, ADMIN_BTN_SECONDARY } from '../../components/restaurant/AdminUi';
import type { SuperAdminSection } from '../../domain/portalRoutes';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

export type { SuperAdminSection } from '../../domain/portalRoutes';

interface SuperAdminLayoutProps {
  activeSection: SuperAdminSection;
  breadcrumbTitle: string;
  adminEmail?: string;
  backendMode?: boolean;
  backendSyncing?: boolean;
  backendError?: string | null;
  onRefresh?: () => void;
  onDismissError?: () => void;
  onSelectSection: (section: SuperAdminSection) => void;
  onOpenAddRestaurant: () => void;
  onLogout: () => void;
  onGoHome: () => void;
  children: React.ReactNode;
}

interface NavItem {
  id: SuperAdminSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

// Grouped exactly like the Restaurant Admin sidebar so both portals share one navigation model.
const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'OVERVIEW',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'PLATFORM MANAGEMENT',
    items: [
      { id: 'restaurants', label: 'Restaurants', icon: Building2 },
      { id: 'demoRequests', label: 'Demo Requests', icon: Inbox },
    ],
  },
  {
    title: 'BILLING',
    items: [
      { id: 'subscriptions', label: 'Subscription Mgmt', icon: CreditCard },
      { id: 'payments', label: 'Payments', icon: Receipt },
    ],
  },
  {
    title: 'INSIGHTS',
    items: [
      { id: 'reports', label: 'Platform Reports', icon: BarChart3 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const SIDEBAR_COLLAPSED_KEY = 'serveqr_sa_sidebar_collapsed';

export const SuperAdminLayout: React.FC<SuperAdminLayoutProps> = ({
  activeSection,
  breadcrumbTitle,
  adminEmail,
  backendMode = false,
  backendSyncing = false,
  backendError = null,
  onRefresh,
  onDismissError,
  onSelectSection,
  onOpenAddRestaurant,
  onLogout,
  onGoHome,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const { confirm } = useConfirm();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  useBodyScrollLock(mobileMenuOpen);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        if (next) sessionStorage.setItem(SIDEBAR_COLLAPSED_KEY, '1');
        else sessionStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const handleRequestSignOut = async () => {
    const returnToMobileMenu = mobileMenuOpen;
    setMobileMenuOpen(false);
    await confirm({
      title: 'Sign Out?',
      description: 'Are you sure you want to sign out of the Super Admin workspace?',
      variant: 'destructive',
      colorScheme: 'restaurant',
      confirmLabel: 'Sign Out',
      processingLabel: 'Signing out...',
      cancelLabel: 'Cancel',
      returnFocus: returnToMobileMenu ? () => mobileMenuButtonRef.current : undefined,
      onConfirm: onLogout,
    });
  };

  const renderSidebar = () => (
    <div className="flex flex-col h-full min-h-0">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
        <button
          type="button"
          onClick={onGoHome}
          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md"
          aria-label="Buffet QR Home"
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

      {/* Workspace indicator — mirrors the restaurant brand block */}
      <div className="px-5 py-3.5 border-b border-white/10 flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#087F5B] text-white flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white truncate">Super Admin</p>
          <p className="text-[11px] text-emerald-300 truncate">Platform Workspace</p>
        </div>
      </div>

      <nav
        aria-label="Super Admin Sidebar"
        className="flex-1 min-h-0 px-3 py-2.5 overflow-y-auto overscroll-contain no-scrollbar"
      >
        {NAV_GROUPS.map((group, groupIndex) => (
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
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      onSelectSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 min-h-[40px] rounded-xl text-[13px] font-medium transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#087F5B] text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-white/10 safe-pb">
        {adminEmail && (
          <div className="px-3.5 pb-2 text-xs text-slate-400 truncate">{adminEmail}</div>
        )}
        <button
          type="button"
          onClick={() => void handleRequestSignOut()}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-slate-300 hover:bg-white/8 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden bg-[#EFF3F8] flex overflow-x-clip">
      <aside
        aria-hidden={sidebarCollapsed}
        className={`hidden lg:flex lg:flex-col shrink-0 bg-[#161412] text-white h-full no-print transition-[width] duration-200 ease-out overflow-hidden ${
          sidebarCollapsed ? 'lg:w-0' : 'lg:w-64'
        }`}
      >
        <div className="w-64 h-full flex flex-col shrink-0">{renderSidebar()}</div>
      </aside>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="sa-mobile-sidebar-overlay"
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
              className="fixed inset-y-0 left-0 z-10 w-64 max-w-[85vw] bg-[#161412] text-white h-full shadow-2xl overflow-y-auto overscroll-contain no-scrollbar"
            >
              {renderSidebar()}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 min-w-0 flex flex-col lg:h-full lg:overflow-y-auto">
        <header className="sticky top-0 z-30 h-16 shrink-0 bg-white/95 backdrop-blur-xl border-b border-slate-300 no-print">
          <div className="mx-auto flex h-full w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                ref={mobileMenuButtonRef}
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-[#161412] cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
                aria-label="Open super admin menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={toggleSidebar}
                title={sidebarCollapsed ? 'Show Sidebar' : 'Hide Sidebar'}
                aria-label={sidebarCollapsed ? 'Show navigation sidebar' : 'Hide navigation sidebar'}
                className="hidden lg:inline-flex items-center justify-center w-9 h-9 text-[#161412] bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] rounded-lg transition-all cursor-pointer shrink-0"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4 text-[#087F5B]" />
                ) : (
                  <PanelLeftClose className="w-4 h-4 text-slate-600" />
                )}
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Super Admin</span>
                <span className="text-slate-300 hidden sm:inline">/</span>
                <h1 className="font-display text-sm sm:text-base font-bold text-[#161412] truncate">{breadcrumbTitle}</h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PwaInstallAction />
              {backendMode && onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={backendSyncing}
                  aria-label="Sync platform data with server"
                  className={`${ADMIN_BTN_SECONDARY} px-2.5 sm:px-3`}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-[#087F5B] ${backendSyncing ? 'animate-spin' : ''}`}
                  />
                  <span className="hidden sm:inline">{backendSyncing ? 'Syncing...' : 'Sync'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAddRestaurant}
                aria-label="Add restaurant"
                className={`${ADMIN_BTN_PRIMARY} px-2.5 sm:px-3.5`}
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Add Restaurant</span>
              </button>
            </div>
          </div>
        </header>

        {backendMode && backendError && (
          <div role="alert" className="bg-amber-50 border-b border-amber-200 text-xs text-amber-950 no-print">
            <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="truncate font-medium">Server sync error: {backendError}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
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
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
};
