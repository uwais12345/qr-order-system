import os from 'os';

const VIRTUAL_ADAPTER_PATTERN =
  /\b(vethernet|wsl|hyper-v|docker|vmware|virtualbox|vbox|loopback|tailscale|zerotier|hamachi)\b/i;

function isPrivateLanIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

/**
 * Returns non-internal LAN IPv4 addresses sorted with physical Wi-Fi/Ethernet
 * interfaces first and virtual hypervisor/WSL adapters last.
 */
export function getLocalLanIpv4Hosts(): string[] {
  const interfaces = os.networkInterfaces();
  const preferred: string[] = [];
  const secondary: string[] = [];

  for (const [ifaceName, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    const isVirtual = VIRTUAL_ADAPTER_PATTERN.test(ifaceName);

    for (const info of addrs) {
      const isIpv4 = info.family === 'IPv4' || (info.family as unknown) === 4;
      if (!isIpv4 || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue;

      if (!isVirtual && isPrivateLanIpv4(info.address)) {
        if (!preferred.includes(info.address)) preferred.push(info.address);
      } else if (!isVirtual) {
        if (!secondary.includes(info.address)) secondary.push(info.address);
      }
    }
  }

  return [...preferred, ...secondary];
}

/**
 * Validates CORS origins strictly against `allowedOrigins` in production/test,
 * while also permitting local LAN & loopback origins in development so mobile
 * devices on the same Wi-Fi can scan table QR codes seamlessly.
 */
export function isAllowedCorsOrigin(
  requestOrigin: string | undefined,
  allowedOrigins: string[],
  nodeEnv: string
): boolean {
  if (!requestOrigin) return true;
  if (allowedOrigins.includes(requestOrigin)) return true;

  if (nodeEnv !== 'development') {
    return false;
  }

  try {
    const url = new URL(requestOrigin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || isPrivateLanIpv4(host);
  } catch {
    return false;
  }
}
