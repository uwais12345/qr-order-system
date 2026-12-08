import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import { parseTableQrRoute } from './domain/serveqrLogic';
import { isPortalRoutePath } from './domain/portalRoutes';
import { ServeQRProvider, useServeQR } from './store/ServeQRStore';
import { ConfirmProvider } from './components/common/ConfirmDialog';
import { NotificationProvider } from './components/common/NotificationProvider';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { PwaRuntimeProvider } from './components/pwa/PwaRuntime';
import { PortalLanding } from './views/PortalLanding';
import { adminPageTransitionVariants, customerPageTransitionVariants } from './components/common/motionTokens';
import { AdminWorkspaceSkeleton, AuthLoginSkeleton, CustomerMenuSkeleton } from './components/common/PortalSkeletons';

const loadSuperAdminModule = () =>
  import('./views/super-admin/SuperAdminModule').then((m) => ({ default: m.SuperAdminModule }));
const loadRestaurantOwnerModule = () =>
  import('./views/restaurant/RestaurantOwnerModule').then((m) => ({ default: m.RestaurantOwnerModule }));
const loadCustomerOrderApp = () =>
  import('./views/customer/CustomerOrderApp').then((m) => ({ default: m.CustomerOrderApp }));

const SuperAdminModule = React.lazy(loadSuperAdminModule);
const RestaurantOwnerModule = React.lazy(loadRestaurantOwnerModule);
const CustomerOrderApp = React.lazy(loadCustomerOrderApp);

function hasStaffSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(
      window.localStorage.getItem('serveqr_api_access_token') ||
        window.localStorage.getItem('serveqr_api_refresh_token')
    );
  } catch {
    return false;
  }
}

function getCurrentLocationState() {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '' };
  }
  return {
    pathname: window.location.pathname,
    search: window.location.search,
  };
}

const ServeQRRouter: React.FC = () => {
  const [loc, setLoc] = useState(getCurrentLocationState);
  const { auth, authChecking } = useServeQR();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const handlePopState = () => setLoc(getCurrentLocationState());
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Preload lazy portal chunks in the background after initial paint for faster route switches
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCustomerOrderApp();
      void loadRestaurantOwnerModule();
      void loadSuperAdminModule();
    }, 600);
    return () => window.clearTimeout(timer);
  }, []);

  // Reset per-tab "View Menu" entry flag whenever the user leaves the customer QR route
  useEffect(() => {
    if (parseTableQrRoute(loc.pathname, loc.search)) return;
    try {
      for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
        const key = window.sessionStorage.key(i);
        if (key && key.startsWith('serveqr_tab_entered::')) {
          window.sessionStorage.removeItem(key);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [loc.pathname, loc.search]);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const url = new URL(to, window.location.origin);
    if (options?.replace) {
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } else {
      window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
    setLoc({ pathname: url.pathname, search: url.search });
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Restore authenticated portal or enforce role-based entry when landing on shared root "/"
  useEffect(() => {
    if (loc.pathname !== '/' || authChecking) return;
    if (auth.superAdminLoggedIn) {
      navigate('/super-admin/dashboard', { replace: true });
      return;
    }
    if (auth.restaurantOwnerLoggedIn) {
      navigate('/restaurant/dashboard', { replace: true });
      return;
    }
    let allowPortalLanding = false;
    try {
      allowPortalLanding = window.sessionStorage.getItem('serveqr_sa_portal_access') === '1';
    } catch {
      allowPortalLanding = false;
    }
    if (!allowPortalLanding) {
      navigate('/restaurant/login', { replace: true });
    }
  }, [auth.restaurantOwnerLoggedIn, auth.superAdminLoggedIn, authChecking, loc.pathname, navigate]);

  const renderRoute = () => {
    // 1. Customer QR Ordering route: /menu/:slug?table=T01
    const qrRoute = parseTableQrRoute(loc.pathname, loc.search);
    if (qrRoute) {
      const params = new URLSearchParams(loc.search);
      return (
        <Suspense fallback={<CustomerMenuSkeleton />}>
          <CustomerOrderApp
            restaurantSlug={qrRoute.restaurantSlug}
            tableNumber={qrRoute.tableNumber}
            branchId={qrRoute.branchId}
            qrToken={params.get('token') ?? undefined}
            autoStart={params.get('autostart') === '1'}
          />
        </Suspense>
      );
    }

    // 2. Super Admin workspace routes: /super-admin*
    if (isPortalRoutePath(loc.pathname, 'super-admin')) {
      const adminFallback =
        !loc.pathname.includes('/login') && hasStaffSessionHint() ? (
          <AdminWorkspaceSkeleton />
        ) : (
          <AuthLoginSkeleton />
        );
      return (
        <Suspense fallback={adminFallback}>
          <SuperAdminModule pathname={loc.pathname} onNavigate={navigate} />
        </Suspense>
      );
    }

    // 3. Restaurant Owner workspace routes: /restaurant*
    if (isPortalRoutePath(loc.pathname, 'restaurant')) {
      const restaurantFallback =
        !loc.pathname.includes('/login') && hasStaffSessionHint() ? (
          <AdminWorkspaceSkeleton colorScheme="restaurant" />
        ) : (
          <AuthLoginSkeleton />
        );
      return (
        <Suspense fallback={restaurantFallback}>
          <RestaurantOwnerModule pathname={loc.pathname} onNavigate={navigate} />
        </Suspense>
      );
    }

    // 4. Default ServeQR Portal Entry (only Super Admin post-logout may view PortalLanding; others redirect)
    let allowPortalLanding = false;
    try {
      allowPortalLanding = window.sessionStorage.getItem('serveqr_sa_portal_access') === '1';
    } catch {
      allowPortalLanding = false;
    }
    if (authChecking || auth.superAdminLoggedIn || auth.restaurantOwnerLoggedIn || !allowPortalLanding) {
      return (
        <AdminWorkspaceSkeleton
          colorScheme={auth.restaurantOwnerLoggedIn || !allowPortalLanding ? 'restaurant' : undefined}
        />
      );
    }

    return <PortalLanding onNavigate={navigate} />;
  };

  const routeKey = loc.pathname.startsWith('/menu')
    ? 'menu'
    : isPortalRoutePath(loc.pathname, 'super-admin')
    ? 'super-admin'
    : isPortalRoutePath(loc.pathname, 'restaurant')
    ? 'restaurant'
    : 'portal';

  const isCustomerRoute = loc.pathname.startsWith('/menu');
  const isSuperAdminRoute = isPortalRoutePath(loc.pathname, 'super-admin');
  const routeVariants =
    reducedMotion || !isCustomerRoute
      ? adminPageTransitionVariants
      : customerPageTransitionVariants;

  return (
    <NotificationProvider enabled={!isSuperAdminRoute}>
      <AnimatePresence mode="wait">
        <motion.div
          key={routeKey}
          variants={routeVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className="w-full min-h-screen"
        >
          {renderRoute()}
        </motion.div>
      </AnimatePresence>
    </NotificationProvider>
  );
};

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppErrorBoundary>
        <ServeQRProvider>
          <ConfirmProvider>
            <PwaRuntimeProvider>
              <ServeQRRouter />
            </PwaRuntimeProvider>
          </ConfirmProvider>
        </ServeQRProvider>
      </AppErrorBoundary>
    </MotionConfig>
  );
}
