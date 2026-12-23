import { preconnect, preload } from 'react-dom';
import { loginImage } from './services/diningImage';
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import { parseTableQrRoute } from './domain/serveqrLogic';
import { restaurantSlugFromHostname, isInvalidBuffetHostname } from './domain/tenantHostname';
import { PublicRestaurantMenu } from './views/customer/PublicRestaurantMenu';
import { resolveAppRoute, type AppRoute } from './domain/portalRoutes';
import { ServeQRProvider, useServeQR } from './store/ServeQRStore';
import { ConfirmProvider } from './components/common/ConfirmDialog';
import { NotificationProvider } from './components/common/NotificationProvider';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { PwaRuntimeProvider } from './components/pwa/PwaRuntime';
import { MarketingSite } from './views/marketing/MarketingSite';
import { marketingOnly, isMarketingHost } from './config/frontendMode';
import { BookDemoPage, BookDemoSuccessPage } from './views/marketing/BookDemoPage';
import { NotFoundPage } from './views/marketing/NotFoundPage';
import { adminPageTransitionVariants, customerPageTransitionVariants } from './components/common/motionTokens';
import { AdminWorkspaceSkeleton, AuthLoginSkeleton, CustomerMenuSkeleton } from './components/common/PortalSkeletons';
import { isAnalyticsPublicPath, pauseMarketingAnalytics } from './services/marketingAnalytics';
import { MarketingAnalytics } from './views/marketing/MarketingAnalytics';

const loadSuperAdminModule = () =>
  import('./views/super-admin/SuperAdminModule').then((m) => ({ default: m.SuperAdminModule }));
const loadRestaurantOwnerModule = () =>
  import('./views/restaurant/RestaurantOwnerModule').then((m) => ({ default: m.RestaurantOwnerModule }));
const loadCustomerOrderApp = () =>
  import('./views/customer/CustomerOrderApp').then((m) => ({ default: m.CustomerOrderApp }));

const loadActivateAccountPage = () =>
  import('./views/saas/ActivateAccountPage').then((m) => ({ default: m.ActivateAccountPage }));
const loadBillingPortal = () =>
  import('./views/saas/BillingPortal').then((m) => ({ default: m.BillingPortal }));

const SuperAdminModule = React.lazy(loadSuperAdminModule);
const ActivateAccountPage = React.lazy(loadActivateAccountPage);
const BillingPortal = React.lazy(loadBillingPortal);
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
  const currentPath = useRef(loc.pathname);
  const { auth, authChecking } = useServeQR();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const handlePopState = () => {
      const next = getCurrentLocationState();
      if (next.pathname !== currentPath.current) pauseMarketingAnalytics();
      currentPath.current = next.pathname;
      setLoc(next);
    };
    window.addEventListener('popstate', handlePopState, true);
    return () => window.removeEventListener('popstate', handlePopState, true);
  }, []);

  // Preload lazy portal chunks in the background after initial paint for faster route switches
  useEffect(() => {
    const timer = window.setTimeout(() => {
      // Preloading is optional. A failed preload is handled by the route's error boundary.
      void loadCustomerOrderApp().catch(() => {});
      void loadRestaurantOwnerModule().catch(() => {});
      void loadSuperAdminModule().catch(() => {});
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
    if (url.pathname !== currentPath.current) pauseMarketingAnalytics();
    currentPath.current = url.pathname;
    if (options?.replace) {
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } else {
      window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
    setLoc({ pathname: url.pathname, search: url.search });
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const tenantSlug = restaurantSlugFromHostname(window.location.hostname);
  const tableMatch = tenantSlug ? /^\/table\/([^/]+)\/?$/.exec(loc.pathname) : null;
  let tableNumber = '';
  try { tableNumber = tableMatch ? decodeURIComponent(tableMatch[1]).trim().toUpperCase() : ''; } catch { /* invalid URL */ }
  const qrRoute = tenantSlug
    ? (tableNumber && /^[A-Z0-9_-]{1,64}$/.test(tableNumber) ? { restaurantSlug: tenantSlug, tableNumber, branchId: new URLSearchParams(loc.search).get('branch') || undefined } : null)
    : parseTableQrRoute(loc.pathname, loc.search);
  const appRoute: AppRoute | null = qrRoute ? null : resolveAppRoute(loc.pathname);

  // `/login` is the public alias for the restaurant owner sign-in. `/` always shows the marketing
  // site — signed-in users are never auto-redirected away from it.
  useEffect(() => {
    if (appRoute?.kind === 'login') {
      navigate(auth.restaurantOwnerLoggedIn ? '/restaurant/dashboard' : '/restaurant/login', { replace: true });
    }
  }, [appRoute?.kind, auth.restaurantOwnerLoggedIn, navigate]);

  const loginRoute = /^\/(?:restaurant\/|super-admin\/)?login\/?$/.test(loc.pathname);
  if (loginRoute && !hasStaffSessionHint()) {
    preload(loginImage.src, {
      as: 'image', imageSrcSet: loginImage.srcSet, imageSizes: loginImage.sizes, fetchPriority: 'high',
    });
  } else if (qrRoute || appRoute?.kind === 'restaurant' || appRoute?.kind === 'super-admin') {
    preconnect('https://res.cloudinary.com');
  }

  const renderRoute = () => {
    if (tenantSlug && /^\/(?:menu\/?)?$/.test(loc.pathname)) return <PublicRestaurantMenu key={tenantSlug} slug={tenantSlug} />;
    if (isInvalidBuffetHostname(window.location.hostname) || (tenantSlug && !qrRoute)) {
      return <main className="p-8"><h1>Restaurant page unavailable</h1><p>Please scan your restaurant’s table QR code.</p></main>;
    }
    // 1. Customer QR Ordering route: /menu/:slug?table=T01 (unchanged, matched first)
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
    if (!appRoute) return null;

    switch (appRoute.kind) {
      // 2. Super Admin workspace: /super-admin* (auth enforced inside the module + backend)
      case 'super-admin': {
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

      // 3. Restaurant workspace: /restaurant* (auth + subscription gate inside the module + backend)
      case 'restaurant': {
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

      // 4. Public marketing site
      case 'marketing':
        return <MarketingSite page={appRoute.page} pathname={loc.pathname} onNavigate={navigate} />;
      case 'book-demo':
        return <BookDemoPage pathname={loc.pathname} onNavigate={navigate} />;
      case 'book-demo-success':
        return <BookDemoSuccessPage pathname={loc.pathname} onNavigate={navigate} />;

      // 5. SaaS system routes
      case 'login':
        return <AuthLoginSkeleton />;
      case 'activate-account':
        return (
          <Suspense fallback={<AuthLoginSkeleton />}>
            <ActivateAccountPage onNavigate={navigate} />
          </Suspense>
        );
      case 'billing':
        return (
          <Suspense fallback={<AdminWorkspaceSkeleton colorScheme="restaurant" />}>
            <BillingPortal view={appRoute.view} search={loc.search} onNavigate={navigate} />
          </Suspense>
        );

      default:
        return <NotFoundPage pathname={loc.pathname} onNavigate={navigate} />;
    }
  };

  const routeKey = qrRoute
    ? 'menu'
    : appRoute?.kind === 'billing'
    ? `billing-${appRoute.view}`
    : appRoute?.kind ?? 'unknown';

  const isCustomerRoute = Boolean(qrRoute);
  const isSuperAdminRoute = appRoute?.kind === 'super-admin';
  const routeVariants =
    reducedMotion || !isCustomerRoute
      ? adminPageTransitionVariants
      : customerPageTransitionVariants;

  return (
    <NotificationProvider enabled={!isSuperAdminRoute}>
      {isAnalyticsPublicPath(loc.pathname) && <MarketingAnalytics pathname={loc.pathname} />}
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

function MarketingOnlyApp() {
  const path = window.location.pathname;
  const route = resolveAppRoute(path);
  const page = route.kind === 'marketing' ? route.page
    : route.kind === 'book-demo' ? 'contact' : null;
  if (!isMarketingHost(window.location.hostname) || !page) {
    return <main className="contact-page"><div className="contact-content">
      <h1>Workspace unavailable</h1>
      <p>Restaurant and account access is currently unavailable.</p>
      <a href="https://buffetqr.in/">Visit BuffetQR home</a>
    </div></main>;
  }
  return <MotionConfig reducedMotion="user"><AppErrorBoundary>
    <MarketingAnalytics pathname={path} />
    <MarketingSite page={page} pathname={path} onNavigate={to => window.location.assign(to)} />
  </AppErrorBoundary></MotionConfig>;
}

export default function App() {
  if (marketingOnly) return <MarketingOnlyApp />;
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
