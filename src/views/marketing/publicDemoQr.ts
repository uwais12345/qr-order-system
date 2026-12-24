import { resolveRestaurantQrUrl } from '../../domain/serveqrLogic';

/** Resolve only the explicitly chosen test restaurant, never an arbitrary tenant. */
export function resolvePublicDemoQr(origin: string, restaurants: Array<{ slug: string; tables: Array<{ qrPath: string }> }>): string | null {
  if (origin !== 'https://buffetqr.in') return null;
  const demo = restaurants.find((restaurant) => restaurant.slug === 'xyz-hotel');
  if (!demo) return null;
  for (const table of demo.tables) {
    try {
      const base = new URL(origin);
      const path = new URL(table.qrPath, base.origin);
      if (path.origin !== base.origin || path.pathname !== '/menu/xyz-hotel' || !path.searchParams.get('token') || !path.searchParams.get('table')) continue;
      return resolveRestaurantQrUrl(base.origin, demo.slug, table.qrPath);
    } catch {
      continue;
    }
  }
  return null;
}
