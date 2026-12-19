import { prisma } from '../config/prisma.js';
import { tenantFromOrigin } from './tenantHostname.js';
import { isAllowedCorsOrigin } from './networkOrigin.js';

export async function isAllowedTenantOrigin(origin: string | undefined, allowed: string[], environment: string): Promise<boolean> {
  if (isAllowedCorsOrigin(origin, allowed, environment)) return true;
  const slug = origin && tenantFromOrigin(origin);
  if (!slug) return false;
  try {
    return Boolean(await prisma.restaurant.findFirst({ where: { slug, status: 'ACTIVE', accountStatus: 'ACTIVE' }, select: { id: true } }));
  } catch { return false; }
}
