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
  subscriptions: '/super-admin/subscriptions',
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
