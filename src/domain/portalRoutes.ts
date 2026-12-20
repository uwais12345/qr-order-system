export const RESTAURANT_SECTION_PATHS = {
  dashboard: '/restaurant/dashboard',
  orders: '/restaurant/orders',
  menu: '/restaurant/menu',
  kds: '/restaurant/kitchen',
  tables: '/restaurant/tables',
  qr: '/restaurant/qr',
  billing: '/restaurant/billing',
  reports: '/restaurant/reports',
  subscription: '/restaurant/subscription',
  settings: '/restaurant/settings',
} as const;

export type RestaurantSection = keyof typeof RESTAURANT_SECTION_PATHS;

export const SUPER_ADMIN_SECTION_PATHS = {
  dashboard: '/super-admin/dashboard',
  restaurants: '/super-admin/restaurants',
  demoRequests: '/super-admin/demo-requests',
  subscriptions: '/super-admin/subscriptions',
  payments: '/super-admin/payments',
  reports: '/super-admin/reports',
  settings: '/super-admin/settings',
} as const;

export type SuperAdminSection = keyof typeof SUPER_ADMIN_SECTION_PATHS;

export interface SuperAdminRoute {
  section: SuperAdminSection;
  restaurantId: string | null;
}

function normalizePathname(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/';
}

export function isPortalRoutePath(
  pathname: string,
  portal: 'restaurant' | 'super-admin'
): boolean {
  const path = normalizePathname(pathname);
  const root = `/${portal}`;
  return path === root || path.startsWith(`${root}/`);
}

export function getRestaurantSectionPath(section: RestaurantSection): string {
  return RESTAURANT_SECTION_PATHS[section];
}

export function getRestaurantSection(pathname: string): RestaurantSection {
  const path = normalizePathname(pathname);
  if (path === '/restaurant') return 'dashboard';

  const match = Object.entries(RESTAURANT_SECTION_PATHS).find(([, route]) => route === path);
  return (match?.[0] as RestaurantSection | undefined) ?? 'dashboard';
}

export function getSuperAdminSectionPath(section: SuperAdminSection): string {
  return SUPER_ADMIN_SECTION_PATHS[section];
}

export function getSuperAdminRestaurantPath(restaurantId: string): string {
  return `${SUPER_ADMIN_SECTION_PATHS.restaurants}/${encodeURIComponent(restaurantId)}`;
}

export function getSuperAdminRoute(pathname: string): SuperAdminRoute {
  const path = normalizePathname(pathname);
  const restaurantDetailsPrefix = `${SUPER_ADMIN_SECTION_PATHS.restaurants}/`;
  if (path.startsWith(restaurantDetailsPrefix)) {
    const encodedId = path.slice(restaurantDetailsPrefix.length);
    if (encodedId && !encodedId.includes('/')) {
      try {
        return {
          section: 'restaurants',
          restaurantId: decodeURIComponent(encodedId),
        };
      } catch {
        return { section: 'restaurants', restaurantId: null };
      }
    }
  }

  if (path === '/super-admin') return { section: 'dashboard', restaurantId: null };
  const match = Object.entries(SUPER_ADMIN_SECTION_PATHS).find(([, route]) => route === path);
  return {
    section: (match?.[0] as SuperAdminSection | undefined) ?? 'dashboard',
    restaurantId: null,
  };
}

// ---------------------------------------------------------------------------
// Public marketing site & SaaS system routes
// ---------------------------------------------------------------------------

export const MARKETING_PAGE_PATHS = {
  home: '/',
  about: '/about',
  features: '/features',
  howItWorks: '/how-it-works',
  pricing: '/pricing',
  contact: '/contact',
  privacy: '/privacy',
  india: '/qr-ordering-software-india',
  tamilNadu: '/restaurant-software-tamil-nadu',
  tirunelveli: '/restaurant-software-tirunelveli',
  hotels: '/hotel-restaurant-qr-ordering',
  cinemas: '/cinema-food-ordering',
} as const;

export type MarketingPage = keyof typeof MARKETING_PAGE_PATHS;

export const SAAS_ROUTE_PATHS = {
  bookDemo: '/book-demo',
  bookDemoSuccess: '/book-demo/success',
  login: '/login',
  activateAccount: '/activate-account',
  subscription: '/subscription',
  subscriptionExpired: '/subscription-expired',
  paymentSuccess: '/payment-success',
  paymentFailed: '/payment-failed',
} as const;

export type BillingPortalView = 'subscription' | 'expired' | 'success' | 'failed';

export type AppRoute =
  | { kind: 'marketing'; page: MarketingPage }
  | { kind: 'book-demo' }
  | { kind: 'book-demo-success' }
  | { kind: 'login' }
  | { kind: 'activate-account' }
  | { kind: 'billing'; view: BillingPortalView }
  | { kind: 'super-admin' }
  | { kind: 'restaurant' }
  | { kind: 'not-found' };

/**
 * Resolves every non-QR path. Public routes never require authentication; `/` is always the
 * marketing home page. Customer QR routes (`/menu/:slug?table=...`) are matched before this.
 */
export function resolveAppRoute(pathname: string): AppRoute {
  const path = normalizePathname(pathname);

  if (isPortalRoutePath(path, 'super-admin')) return { kind: 'super-admin' };
  if (isPortalRoutePath(path, 'restaurant')) return { kind: 'restaurant' };

  const marketing = (Object.entries(MARKETING_PAGE_PATHS) as [MarketingPage, string][]).find(
    ([, route]) => route === path
  );
  if (marketing) return { kind: 'marketing', page: marketing[0] };

  switch (path) {
    case SAAS_ROUTE_PATHS.bookDemo:
      return { kind: 'book-demo' };
    case SAAS_ROUTE_PATHS.bookDemoSuccess:
      return { kind: 'book-demo-success' };
    case SAAS_ROUTE_PATHS.login:
      return { kind: 'login' };
    case SAAS_ROUTE_PATHS.activateAccount:
      return { kind: 'activate-account' };
    case SAAS_ROUTE_PATHS.subscription:
      return { kind: 'billing', view: 'subscription' };
    case SAAS_ROUTE_PATHS.subscriptionExpired:
      return { kind: 'billing', view: 'expired' };
    case SAAS_ROUTE_PATHS.paymentSuccess:
      return { kind: 'billing', view: 'success' };
    case SAAS_ROUTE_PATHS.paymentFailed:
      return { kind: 'billing', view: 'failed' };
    default:
      return { kind: 'not-found' };
  }
}

/** Restaurant sections that stay reachable when the subscription has lapsed. */
export function isRestaurantSectionAllowedWhenLapsed(section: RestaurantSection): boolean {
  return section === 'subscription';
}
