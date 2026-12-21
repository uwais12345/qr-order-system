import { publicListing, publicPlanPreview } from '../demo/publicPlan.js';
/**
 * Super Admin Response Serializers
 *
 * Ensures all Super Admin API payloads expose only human-readable public IDs
 * (e.g., SR001) and plan codes instead of internal database UUID primary/foreign keys.
 */

const UUID_STRING_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeAuditMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k === 'planId' || k === 'actorUserId' || k === 'restaurantId' || k === 'entityId') {
      continue;
    }
    if (typeof v === 'string' && UUID_STRING_REGEX.test(v)) {
      continue;
    }
    cleaned[k] = v;
  }
  return cleaned;
}

export function serializeSuperAdminPlan(plan: any) {
  if (!plan) return undefined;
  return {
    id: plan.code ?? plan.id,
    code: plan.code,
    name: plan.name,
    price: plan.price,
    annualPrice: plan.annualPrice ?? null,
    billingPeriod: plan.billingPeriod ?? 'MONTHLY',
    featureConfig: plan.featureConfig ?? null,
    publicListing: publicListing(plan),
    publicPreview: publicPlanPreview(plan),
    status: plan.status ?? 'ACTIVE',
    ...(plan._count ? { _count: plan._count } : {}),
  };
}

export function serializeSuperAdminSubscription(sub: any, publicId: string, index: number) {
  if (!sub) return undefined;
  return {
    invoiceRef: `INV-${publicId}-${index + 1}`,
    status: sub.status,
    billingCycle: sub.billingCycle ?? sub.plan?.billingPeriod ?? 'MONTHLY',
    customMonthlyPrice: sub.customMonthlyPrice ?? null,
    customAnnualPrice: sub.customAnnualPrice ?? null,
    paymentStatus: sub.paymentStatus ?? 'PAID',
    providerReference: sub.providerReference ?? null,
    startsAt: sub.startsAt ?? null,
    endsAt: sub.endsAt ?? null,
    createdAt: sub.createdAt ?? null,
    ...(sub.plan ? { plan: serializeSuperAdminPlan(sub.plan) } : {}),
  };
}

export function serializeSuperAdminAuditLog(
  log: any,
  publicIdByInternalId?: Map<string, string>
) {
  const mappedRestId = log?.restaurant
    ? log.restaurant.publicId ??
      (log.restaurant.id ? publicIdByInternalId?.get(log.restaurant.id) : undefined) ??
      log.restaurant.id
    : undefined;

  return {
    action: log.action,
    entityType: log.entityType,
    metadata: sanitizeAuditMetadata(log.metadata),
    createdAt: log.createdAt,
    actorUser: log.actorUser
      ? {
          email: log.actorUser.email,
          displayName: log.actorUser.displayName,
        }
      : null,
    restaurant: log.restaurant
      ? {
          id: mappedRestId,
          publicId: mappedRestId,
          name: log.restaurant.name,
          slug: log.restaurant.slug,
        }
      : null,
  };
}

export function serializeSuperAdminRestaurant(dto: any) {
  if (!dto) return null;
  const publicId = String(dto.publicId || dto.id);

  return {
    id: publicId,
    publicId,
    name: dto.name,
    slug: dto.slug,
    logoUrl: dto.logoUrl ?? null,
    businessType: dto.businessType ?? null,
    contactEmail: dto.contactEmail ?? null,
    contactPhone: dto.contactPhone ?? null,
    ownerPhone: dto.ownerPhone ?? null,
    status: dto.status,
    accountStatus: dto.accountStatus ?? dto.status ?? 'ACTIVE',
    currencyCode: dto.currencyCode ?? 'INR',
    currencySymbol: dto.currencySymbol ?? '₹',
    inviteToken: dto.inviteToken ?? null,
    inviteSetupCompleted: Boolean(dto.inviteSetupCompleted ?? true),
    mustChangePassword: Boolean(dto.mustChangePassword ?? false),
    payAtRestaurantEnabled: Boolean(dto.payAtRestaurantEnabled),
    otpVerificationEnabled: Boolean(dto.otpVerificationEnabled),
    createdAt: dto.createdAt ?? null,
    updatedAt: dto.updatedAt ?? null,
    branches: Array.isArray(dto.branches)
      ? dto.branches.map((b: any, idx: number) => ({
          id: `${publicId}-B${idx + 1}`,
          name: b.name,
          addressLine1: b.addressLine1 ?? null,
          city: b.city ?? null,
          state: b.state ?? null,
          pincode: b.pincode ?? null,
          status: b.status ?? 'ACTIVE',
          ...(b._count ? { _count: b._count } : {}),
          ...(Array.isArray(b.tables)
            ? {
                tables: b.tables.map((t: any) => ({
                  tableCode: t.tableCode,
                  displayName: t.displayName,
                  capacity: t.capacity,
                  status: t.status,
                  occupancyStatus: t.occupancyStatus,
                  createdAt: t.createdAt,
                  ...(t._count ? { _count: t._count } : {}),
                })),
              }
            : {}),
        }))
      : [],
    subscriptions: Array.isArray(dto.subscriptions)
      ? dto.subscriptions.map((sub: any, idx: number) =>
          serializeSuperAdminSubscription(sub, publicId, idx)
        )
      : [],
    memberships: Array.isArray(dto.memberships)
      ? dto.memberships.map((m: any) => ({
          role: m.role,
          status: m.status ?? 'ACTIVE',
          user: m.user
            ? {
                email: m.user.email,
                displayName: m.user.displayName,
                ...(m.user.status ? { status: m.user.status } : {}),
              }
            : null,
        }))
      : [],
    taxRules: Array.isArray(dto.taxRules)
      ? dto.taxRules.map((tr: any) => ({
          name: tr.name,
          rate: tr.rate,
          calculationType: tr.calculationType ?? 'PERCENTAGE',
          isActive: Boolean(tr.isActive ?? true),
        }))
      : undefined,
    paymentConfig: dto.paymentConfig ?? null,
    ...(dto.analytics ? { analytics: dto.analytics } : {}),
    ...(dto._count ? { _count: dto._count } : {}),
    ...(Array.isArray(dto.auditLogs)
      ? {
          auditLogs: dto.auditLogs.map((log: any) =>
            serializeSuperAdminAuditLog({
              ...log,
              restaurant: { id: publicId, publicId, name: dto.name, slug: dto.slug },
            })
          ),
        }
      : {}),
    ...(dto.inspectionStats
      ? {
          inspectionStats: {
            tableCount: Number(dto.inspectionStats.tableCount ?? 0),
            activeQrCount: Number(dto.inspectionStats.activeQrCount ?? 0),
            menuItemCount: Number(dto.inspectionStats.menuItemCount ?? 0),
            totalOrders: Number(dto.inspectionStats.totalOrders ?? 0),
            grossOrderValue: Number(dto.inspectionStats.grossOrderValue ?? 0),
            settledBillsCount: Number(dto.inspectionStats.settledBillsCount ?? 0),
            settledAmount: Number(dto.inspectionStats.settledAmount ?? 0),
            recentOrders: Array.isArray(dto.inspectionStats.recentOrders)
              ? dto.inspectionStats.recentOrders.map((o: any) => ({
                  orderNumber: o.orderNumber,
                  tableCode: o.tableCode,
                  customerName: o.customerName,
                  status: o.status,
                  grandTotal: Number(o.grandTotal ?? 0),
                  createdAt: o.createdAt,
                }))
              : [],
          },
        }
      : {}),
  };
}

export function serializeSuperAdminPaymentStatus(
  dto: Record<string, any>,
  publicId: string
): Record<string, any> {
  const sanitized: Record<string, any> = { ...dto, restaurantId: publicId };
  if (Array.isArray(sanitized.auditLogs)) {
    sanitized.auditLogs = sanitized.auditLogs.map((entry: any) => ({
      action: entry.action,
      previousValue: entry.previousValue,
      newValue: entry.newValue,
      createdAt: entry.createdAt,
      actor: entry.actor
        ? {
            displayName: entry.actor.displayName,
            email: entry.actor.email,
          }
        : null,
    }));
  }
  return sanitized;
}
