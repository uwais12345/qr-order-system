const reserved = new Set(['app', 'api', 'www', 'admin', 'auth', 'mail', 'assets', 'static', 'support', 'staging', 'status']);

export function restaurantSlugFromHostname(hostname: string): string | null {
  const match = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.buffetqr\.in$/.exec(hostname.toLowerCase());
  return match && match[1].length >= 2 && !reserved.has(match[1]) ? match[1] : null;
}

export function isInvalidBuffetHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host.endsWith('.buffetqr.in') && !['app', 'api', 'www'].some((s) => host === `${s}.buffetqr.in`) && !restaurantSlugFromHostname(host);
}
