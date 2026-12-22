import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  getSuperAdminRestaurantPath,
  getSuperAdminRoute,
  getSuperAdminSectionPath,
} from '../../domain/portalRoutes';
import { useServeQR } from '../../store/ServeQRStore';
import { LogoutSuccessView } from '../../components/common/LogoutSuccessView';
import { AuthLoginView } from '../AuthLoginView';
import { AUTH_FEEDBACK_DURATION_MS } from '../authFeedback';
import { SuperAdminLayout } from './SuperAdminLayout';
import { SuperAdminDashboard } from './SuperAdminDashboard';
import { RestaurantsView } from './RestaurantsView';
import { AddRestaurantWizard } from './AddRestaurantWizard';
import { RestaurantInspectionView } from './RestaurantInspectionView';
import {
  SuperAdminReportsView,
  SuperAdminSettingsView,
  SuperAdminSubscriptionsView,
} from './SubscriptionsAndReports';
import { SuperAdminErrorBoundary } from './SuperAdminErrorBoundary';
import { DemoRequestsView } from './DemoRequestsView';
import { adminPageTransitionVariants } from '../../components/common/motionTokens';

interface SuperAdminModuleProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

export const SuperAdminModule: React.FC<SuperAdminModuleProps> = ({ pathname, onNavigate }) => {
  const {
    auth,
    authChecking,
    backendMode,
    backendSyncing,
    backendError,
    refreshFromBackend,
    clearBackendError,
    logoutSuperAdmin,
  } = useServeQR();
  const [showAddWizard, setShowAddWizard] = useState(false);
  const [loginPending, setLoginPending] = useState(false);
  const [logoutSuccess, setLogoutSuccess] = useState(false);
  const logoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { section, restaurantId: inspectingRestaurantId } = getSuperAdminRoute(pathname);

  useEffect(() => {
    return () => {
      if (logoutTimerRef.current) clearTimeout(logoutTimerRef.current);
    };
  }, []);

  const handleLogout = () => {
    if (logoutSuccess) return;
    setLogoutSuccess(true);
    try {
      window.sessionStorage.setItem('serveqr_sa_portal_access', '1');
    } catch {
      // ignore
    }
    logoutSuperAdmin();
    logoutTimerRef.current = setTimeout(() => {
      logoutTimerRef.current = null;
      onNavigate('/');
    }, AUTH_FEEDBACK_DURATION_MS);
  };

  if (logoutSuccess) {
    return <LogoutSuccessView />;
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#EFF3F8] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-400/90 rounded-xl px-6 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] flex items-center gap-3 text-sm font-medium text-slate-600">
          <span className="h-4 w-4 rounded-full border-2 border-[#087F5B] border-t-transparent animate-spin" />
          Verifying administrator session...
        </div>
      </div>
    );
  }

  if (!auth.superAdminLoggedIn || loginPending) {
    return (
      <AuthLoginView
        role="super-admin"
        onSuccess={() => onNavigate('/super-admin/dashboard')}
        onBack={() => onNavigate('/')}
        onLoginPendingChange={setLoginPending}
      />
    );
  }

  const breadcrumbTitle = inspectingRestaurantId
    ? 'Restaurant Inspection'
    : section === 'dashboard'
    ? 'Dashboard'
    : section === 'restaurants'
    ? 'Restaurants'
    : section === 'demoRequests'
    ? 'Demo Requests'
    : section === 'payments'
    ? 'Payments'
    : section === 'subscriptions'
    ? 'Subscription Management'
    : section === 'reports'
    ? 'Platform Reports'
    : 'Settings';

  return (
    <>
      <SuperAdminLayout
        activeSection={section}
        breadcrumbTitle={breadcrumbTitle}
        adminEmail={auth.superAdminEmail || undefined}
        backendMode={backendMode}
        backendSyncing={backendSyncing}
        backendError={backendError}
        onRefresh={() => void refreshFromBackend()}
        onDismissError={clearBackendError}
        onSelectSection={(next) => onNavigate(getSuperAdminSectionPath(next))}
        onOpenAddRestaurant={() => setShowAddWizard(true)}
        onLogout={handleLogout}
        onGoHome={() => onNavigate('/')}
      >
        <SuperAdminErrorBoundary
          resetKey={inspectingRestaurantId ?? section}
          onReset={() => {
            onNavigate(getSuperAdminSectionPath('dashboard'));
            clearBackendError();
          }}
        >
          {inspectingRestaurantId ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={`inspect-${inspectingRestaurantId}`}
                variants={adminPageTransitionVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full"
              >
                <RestaurantInspectionView
                  restaurantId={inspectingRestaurantId}
                  onBack={() => onNavigate(getSuperAdminSectionPath('restaurants'))}
                />
              </motion.div>
            </AnimatePresence>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={section}
                variants={adminPageTransitionVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full"
              >
                {section === 'dashboard' ? (
                  <SuperAdminDashboard
                    onOpenAddRestaurant={() => setShowAddWizard(true)}
                    onInspectRestaurant={(r) => onNavigate(getSuperAdminRestaurantPath(r.id))}
                    onViewAllRestaurants={() =>
                      onNavigate(getSuperAdminSectionPath('restaurants'))
                    }
                  />
                ) : section === 'restaurants' ? (
                  <RestaurantsView
                    onOpenAddRestaurant={() => setShowAddWizard(true)}
                    onInspectRestaurant={(r) => onNavigate(getSuperAdminRestaurantPath(r.id))}
                  />
                ) : section === 'demoRequests' ? (
                  <DemoRequestsView />
                ) : section === 'payments' ? (
                  <SuperAdminSubscriptionsView key="payments" initialTab="payments" />
                ) : section === 'subscriptions' ? (
                  <SuperAdminSubscriptionsView key="subscriptions" />
                ) : section === 'reports' ? (
                  <SuperAdminReportsView />
                ) : (
                  <SuperAdminSettingsView />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </SuperAdminErrorBoundary>
      </SuperAdminLayout>

      {showAddWizard && (
        <SuperAdminErrorBoundary resetKey="wizard" onReset={() => setShowAddWizard(false)}>
          <AddRestaurantWizard
            onClose={() => setShowAddWizard(false)}
            onCreated={(rest) => {
              setShowAddWizard(false);
              onNavigate(getSuperAdminRestaurantPath(rest.id));
            }}
          />
        </SuperAdminErrorBoundary>
      )}
    </>
  );
};
