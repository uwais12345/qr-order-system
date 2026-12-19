const env = (import.meta as ImportMeta & { env?: Record<string, string> }).env;

// Cloudflare's dedicated Vite mode always wins, even if an environment variable is false.
export function isMarketingOnlyMode(value = env?.VITE_MARKETING_ONLY, mode = env?.MODE): boolean {
  return mode === 'cloudflare-marketing' || value === 'true';
}

export const marketingOnly = isMarketingOnlyMode();

export function isMarketingHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'buffetqr.in' || host === 'www.buffetqr.in' ||
    host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ||
    /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(host);
}
