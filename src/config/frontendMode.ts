const env = (import.meta as ImportMeta & { env?: Record<string, string> }).env;

export function isMarketingOnlyMode(value = env?.VITE_MARKETING_ONLY): boolean {
  return value === 'true';
}

export const marketingOnly = isMarketingOnlyMode();

export function isMarketingHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return !host.endsWith('.buffetqr.in') || host === 'www.buffetqr.in';
}
