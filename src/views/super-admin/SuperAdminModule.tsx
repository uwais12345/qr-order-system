import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  getSuperAdminRestaurantPath,
  getSuperAdminRoute,
  getSuperAdminSectionPath,
} from '../../domain/portalRoutes';
import { useServeQR } from '../../store/ServeQRStore';
import { AuthLoginView } from '../AuthLoginView';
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
  const { section, restaurantId: inspectingRestaurantId } = getSuperAdminRoute(pathname);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F7F9FC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-5 shadow-sm flex items-center gap-3 text-sm font-medium text-slate-600">
          <span className="h-4 w-4 rounded-full border-2 border-[#087F5B] border-t-transparent animate-spin" />
          Verifying administrator session...
        </div>
      </div>
    );
  }

  if (!auth.superAdminLoggedIn) {
    return (
      <AuthLoginView
        role="super-admin"
        onSuccess={() => onNavigate('/super-admin/dashboard')}
        onBack={() => onNavigate('/')}
      />
    );
  }

  const breadcrumbTitle = inspectingRestaurantId
    ? 'Restaurant Inspection'
    : section === 'dashboard'
    ? 'Dashboard'
    : section === 'restaurants'
    ? 'Restaurants'
    : section === 'subscriptions'
    ? 'Subscriptions'
    : section === 'reports'
    ? 'Platform Reports'
    : 'Settings';

  return (
    <>
      <SuperAdminLayout
        activeSection={section}
        breadcrumbTitle={breadcrumbTitle}
        backendMode={backendMode}
        backendSyncing={backendSyncing}
        backendError={backendError}
        onRefresh={() => void refreshFromBackend()}
        onDismissError={clearBackendError}
        onSelectSection={(next) => onNavigate(getSuperAdminSectionPath(next))}
        onOpenAddRestaurant={() => setShowAddWizard(true)}
        onLogout={() => {
          try {
            window.sessionStorage.setItem('serveqr_sa_portal_access', '1');
          } catch {
            // ignore
          }
          logoutSuperAdmin();
          onNavigate('/');
        }}
        onGoHome={() => onNavigate('/')}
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
              ) : section === 'subscriptions' ? (
                <SuperAdminSubscriptionsView />
              ) : section === 'reports' ? (
                <SuperAdminReportsView />
              ) : (
                <SuperAdminSettingsView />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </SuperAdminLayout>

      {showAddWizard && (
        <AddRestaurantWizard
          onClose={() => setShowAddWizard(false)}
          onCreated={(rest) => {
            setShowAddWizard(false);
            onNavigate(getSuperAdminRestaurantPath(rest.id));
          }}
        />
      )}
    </>
  );
};
