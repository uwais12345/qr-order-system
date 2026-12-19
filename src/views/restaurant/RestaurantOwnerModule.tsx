import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, Lock, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import {
  resolveAuthenticatedRestaurantWorkspace,
  scopeOrdersByRestaurant,
} from '../../domain/serveqrLogic';
import {
  getRestaurantSection,
  getRestaurantSectionPath,
  isRestaurantSectionAllowedWhenLapsed,
  SAAS_ROUTE_PATHS,
} from '../../domain/portalRoutes';
import { formatAccessDate, useSubscriptionAccess } from '../../hooks/useSubscriptionAccess';
import { useServeQR } from '../../store/ServeQRStore';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { adminPageTransitionVariants } from '../../components/common/motionTokens';
import { AuthLoginView } from '../AuthLoginView';
import { RestaurantLayout, type RestaurantSection } from './RestaurantLayout';
import { RestaurantDashboard } from './RestaurantDashboard';
import { MenuManagementView } from './MenuManagementView';
import { TableManagementView } from './TableManagementView';
import { QrManagementView } from './QrManagementView';
import { OrdersView } from './OrdersView';
import { KitchenDisplayView } from './KitchenDisplayView';
import { BillingCashierView } from './BillingCashierView';
import { RestaurantSubscriptionView } from './RestaurantSubscriptionView';
import {
  RestaurantReportsView,
  RestaurantSettingsView,
} from './ReportsAndSettingsViews';
import { AdminWorkspaceSkeleton } from '../../components/common/PortalSkeletons';
import { LogoutSuccessView } from '../../components/common/LogoutSuccessView';
import { AUTH_FEEDBACK_DURATION_MS } from '../authFeedback';

interface RestaurantOwnerModuleProps {
  pathname: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

export const RestaurantOwnerModule: React.FC<RestaurantOwnerModuleProps> = ({
  pathname,
  onNavigate,
}) => {
  const {
    state,
    auth,
    authChecking,
    backendMode,
    backendSyncing,
    backendError,
    refreshFromBackend,
    clearBackendError,
    logoutRestaurantOwner,
    completeOwnerFirstLoginPasswordChange,
  } = useServeQR();
  const section = getRestaurantSection(pathname);
  const navigateToSection = (next: RestaurantSection) => {
    onNavigate(getRestaurantSectionPath(next));
  };

  // Mandatory first-login password setup state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [loginPending, setLoginPending] = useState(false);
  const [logoutSuccess, setLogoutSuccess] = useState(false);
  const logoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!loginPending || !auth.restaurantOwnerLoggedIn) return;
    const safetyTimer = window.setTimeout(() => {
      setLoginPending(false);
    }, 3000);
    return () => window.clearTimeout(safetyTimer);
  }, [loginPending, auth.restaurantOwnerLoggedIn]);

  useEffect(() => {
    return () => {
      if (logoutTimerRef.current) clearTimeout(logoutTimerRef.current);
    };
  }, []);

  // Subscription lifecycle (trial / active / expired). The backend enforces access with HTTP 402;
  // this only routes lapsed tenants to the standalone billing portal and shows renewal reminders.
  const { access: subscriptionAccess } = useSubscriptionAccess(
    auth.restaurantOwnerLoggedIn && !loginPending ? auth.restaurantId : null
  );
  const subscriptionLapsed = Boolean(subscriptionAccess && !subscriptionAccess.accessAllowed);

  useEffect(() => {
    if (!subscriptionLapsed || isRestaurantSectionAllowedWhenLapsed(section)) return;
    onNavigate(SAAS_ROUTE_PATHS.subscriptionExpired, { replace: true });
  }, [onNavigate, section, subscriptionLapsed]);

  const restaurant = auth.restaurantOwnerLoggedIn
    ? resolveAuthenticatedRestaurantWorkspace(state.restaurants, auth.restaurantId, backendMode)
    : null;

  const handleLogout = (destination: string) => {
    if (logoutSuccess) return;
    logoutRestaurantOwner();
    onNavigate(destination);
  };

  const handleFirstLoginSignOut = () => handleLogout('/');

  if (
    authChecking ||
    (auth.restaurantOwnerLoggedIn && !restaurant && !loginPending && backendSyncing)
  ) {
    return <AdminWorkspaceSkeleton colorScheme="restaurant" />;
  }

  if (auth.restaurantOwnerLoggedIn && !restaurant && !loginPending) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#F5F6F9] p-6">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm space-y-4">
          <h2 className="font-display text-lg font-bold text-[#161412]">Unable to load workspace</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            {backendError || 'Could not find your restaurant workspace. Please retry or sign in again.'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                clearBackendError();
                void refreshFromBackend();
              }}
              className="flex-1 min-h-[40px] rounded-xl bg-[#161412] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0E0D0C] cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => handleLogout('/restaurant/login')}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!auth.restaurantOwnerLoggedIn || !restaurant || loginPending) {
    return (
      <AuthLoginView
        role="restaurant-owner"
        onSuccess={() => onNavigate('/restaurant/dashboard')}
        onBack={() => onNavigate('/')}
        onLoginPendingChange={setLoginPending}
      />
    );
  }

  // Requirement §7: Mandatory password change on first login for newly provisioned restaurants
  if (restaurant.mustChangePassword) {
    const handleSetPassword = async (e: React.FormEvent) => {
      e.preventDefault();
      if (backendMode && !currentPassword.trim()) {
        setPwError('Please enter your current temporary password.');
        return;
      }
      if (newPassword.trim().length < 8) {
        setPwError('New password must be at least 8 characters long.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setPwError('Passwords do not match. Please re-enter carefully.');
        return;
      }
      setPwError('');
      setIsUpdatingPassword(true);
      const res = await completeOwnerFirstLoginPasswordChange(restaurant.id, {
        currentPassword,
        newPassword: newPassword.trim(),
      });
      setIsUpdatingPassword(false);
      if (!res.ok) {
        setPwError(res.error ?? 'Unable to update password.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    };

    return (
      <div className="min-h-screen bg-[#F7F9FC] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <ServeQRLogo size="sm" darkColor="#161412" />
            <span className="text-xs font-mono font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
              First Login Setup
            </span>
          </div>

          <div>
            <h1 className="font-display text-xl font-bold text-[#161412]">
              Set Your Permanent Password
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
              Welcome, <strong>{restaurant.ownerName}</strong>. For security, please replace your
              temporary onboarding access for <strong>{restaurant.name}</strong> before entering the
              dashboard.
            </p>
          </div>

          {pwError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {pwError}
            </div>
          )}

          <form onSubmit={handleSetPassword} className="space-y-4">
            {backendMode && (
              <div>
                <label htmlFor="first-current-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                  Temporary / Current Password *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="first-current-pw"
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter temporary password"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="first-new-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                New Password (min 8 characters) *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="first-new-pw"
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label htmlFor="first-confirm-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                Confirm New Password *
              </label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="first-confirm-pw"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isUpdatingPassword}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg cursor-pointer transition-colors"
            >
              {isUpdatingPassword ? 'Updating Password...' : 'Update Password & Enter Workspace'}
            </button>
          </form>

          <button
            type="button"
            onClick={handleFirstLoginSignOut}
            className="w-full min-h-10 cursor-pointer text-center text-xs font-medium text-slate-500 hover:text-slate-700"
          >
            Sign out and return to home
          </button>
        </div>
      </div>
    );
  }

  const tenantOrders = scopeOrdersByRestaurant(state.orders, restaurant.id);
  const pendingCount = tenantOrders.filter(
    (o) =>
      o.status === 'Pending' ||
      o.status === 'Accepted' ||
      o.status === 'Preparing' ||
      o.status === 'Ready'
  ).length;

  if (subscriptionLapsed && !isRestaurantSectionAllowedWhenLapsed(section)) {
    // Redirect to /subscription-expired is in flight; avoid flashing operational screens.
    return <AdminWorkspaceSkeleton colorScheme="restaurant" />;
  }

  const isKitchenStaff = auth.staffRole === 'KITCHEN';
  const effectiveSection: RestaurantSection =
    isKitchenStaff && !['kds', 'orders', 'menu'].includes(section) ? 'kds' : section;

  const reminder =
    subscriptionAccess?.accessAllowed && subscriptionAccess.showReminder ? subscriptionAccess : null;

  return (
    <RestaurantLayout
      restaurant={restaurant}
      activeSection={effectiveSection}
      pendingOrdersCount={pendingCount}
      staffRole={auth.staffRole}
      backendMode={backendMode}
      backendSyncing={backendSyncing}
      backendError={backendError}
      onRefresh={() => void refreshFromBackend()}
      onDismissError={clearBackendError}
      onSelectSection={navigateToSection}
      onLogout={() => {
        try {
          window.sessionStorage.removeItem('serveqr_sa_portal_access');
        } catch {
          // ignore
        }
        handleLogout('/restaurant/login');
      }}
      onGoHome={() => navigateToSection('dashboard')}
    >
      {reminder && (
        <div
          role="status"
          className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              {reminder.isTrial ? 'Your free trial' : 'Your subscription'}{' '}
              {reminder.daysRemaining === 0
                ? 'ends today'
                : `ends in ${reminder.daysRemaining ?? '—'} day${reminder.daysRemaining === 1 ? '' : 's'}`}{' '}
              ({formatAccessDate(reminder.endsAt ?? reminder.trialEndsAt)}).{' '}
              {reminder.canManageBilling
                ? 'Choose a plan to keep your workspace running without interruption.'
                : 'Ask the restaurant owner to renew the subscription.'}
            </span>
          </div>
          {reminder.canManageBilling && (
            <button
              type="button"
              onClick={() => onNavigate(SAAS_ROUTE_PATHS.subscription)}
              className="shrink-0 rounded-lg bg-[#161412] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0E0D0C] cursor-pointer"
            >
              {reminder.isTrial ? 'Choose a plan' : 'Renew now'}
            </button>
          )}
        </div>
      )}
      <motion.div
        key={effectiveSection}
        variants={adminPageTransitionVariants}
        initial="initial"
        animate="animate"
        className="w-full"
      >
        {effectiveSection === 'dashboard' && (
          <RestaurantDashboard restaurant={restaurant} onNavigateSection={navigateToSection} />
        )}
        {effectiveSection === 'menu' && <MenuManagementView restaurant={restaurant} />}
        {effectiveSection === 'tables' && (
          <TableManagementView
            restaurant={restaurant}
            onOpenQrManagement={() => navigateToSection('qr')}
          />
        )}
        {effectiveSection === 'qr' && (
          <QrManagementView
            restaurant={restaurant}
            onTestQrRoute={(path) => onNavigate(path)}
            onGoToTables={() => navigateToSection('tables')}
          />
        )}
        {effectiveSection === 'orders' && <OrdersView restaurant={restaurant} />}
        {effectiveSection === 'kds' && <KitchenDisplayView restaurant={restaurant} />}
        {effectiveSection === 'billing' && <BillingCashierView restaurant={restaurant} />}
        {effectiveSection === 'reports' && <RestaurantReportsView restaurant={restaurant} />}
        {effectiveSection === 'subscription' && <RestaurantSubscriptionView restaurant={restaurant} />}
        {effectiveSection === 'settings' && <RestaurantSettingsView restaurant={restaurant} />}
      </motion.div>
    </RestaurantLayout>
  );
};
