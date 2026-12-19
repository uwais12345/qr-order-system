export const RESERVED_SUBDOMAINS = new Set(['app', 'api', 'www', 'admin', 'auth', 'mail', 'assets', 'static', 'support', 'staging', 'status']);

export function isRestaurantSubdomain(slug: string): boolean {
  return slug.length >= 2 && slug.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug) && !RESERVED_SUBDOMAINS.has(slug);
}

// Accept only canonical, single-label HTTPS origins. Never use forwarded host headers.
export function tenantFromOrigin(origin: string, domain = 'buffetqr.in'): string | null {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.port || url.origin !== origin || !url.hostname.endsWith(`.${domain}`)) return null;
    const slug = url.hostname.slice(0, -(domain.length + 1));
    return isRestaurantSubdomain(slug) ? slug : null;
  } catch { return null; }
}
