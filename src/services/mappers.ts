import type {
  CustomizationGroup,
  DiningTable,
  MenuItem,
  Order,
  OrderCheckoutPaymentMethod,
  OrderStatus,
  PaymentStatus,
  PlatformActivity,
  Restaurant,
  RestaurantStatus,
  SubscriptionInvoice,
  SubscriptionPaymentStatus,
  SubscriptionPlan,
  SubscriptionPlanConfig,
  SubscriptionStatus,
} from '../domain/types';

export type BackendOrderStatus =
  | 'AWAITING_PAYMENT'
  | 'PENDING'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'REJECTED'
  | 'CANCELLED';

export type BackendPaymentStatus =
  | 'INITIATED'
  | 'PENDING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'REFUNDED';

export function mapBackendOrderStatusToUi(status: string): OrderStatus {
  switch (status.toUpperCase()) {
    case 'AWAITING_PAYMENT':
      return 'Awaiting Payment';
    case 'PENDING':
      return 'Pending';
    case 'ACCEPTED':
      return 'Accepted';
    case 'PREPARING':
      return 'Preparing';
    case 'READY':
      return 'Ready';
    case 'SERVED':
      return 'Served';
    case 'REJECTED':
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return 'Pending';
  }
}

export function mapUiOrderStatusToBackend(status: OrderStatus): BackendOrderStatus {
  switch (status) {
    case 'Awaiting Payment':
      return 'AWAITING_PAYMENT';
    case 'Pending':
      return 'PENDING';
    case 'Accepted':
      return 'ACCEPTED';
    case 'Preparing':
      return 'PREPARING';
    case 'Ready':
      return 'READY';
    case 'Served':
    case 'Completed':
      return 'SERVED';
    case 'Cancelled':
      return 'CANCELLED';
    default:
      return 'PENDING';
  }
}

export function mapBackendPaymentsToUiStatus(
  payments?: {
    status?: string;
    amount?: string | number;
    refundedAmount?: string | number;
    isReconciliationExcess?: boolean;
  }[],
  grandTotal?: number,
  explicitBackendStatus?: string
): PaymentStatus {
  if (explicitBackendStatus === 'PAID') return 'Paid';
  if (explicitBackendStatus === 'PARTIALLY_PAID') return 'Partially Paid';
  if (explicitBackendStatus === 'REFUNDED') return 'Refunded';
  if (explicitBackendStatus === 'UNPAID') return 'Pending';

  if (!payments || payments.length === 0) return 'Pending';

  const succeededPayments = payments.filter(
    (p) => p.status === 'SUCCEEDED' && !p.isReconciliationExcess
  );
  if (succeededPayments.length > 0) {
    const hasExplicitAmounts = succeededPayments.every(
      (p) => p.amount !== undefined && p.amount !== null && Number.isFinite(Number(p.amount))
    );
    if (hasExplicitAmounts) {
      const paidPaise = succeededPayments.reduce((sum, p) => {
        const amt = Math.round(Number(p.amount) * 100);
        const ref = Number.isFinite(Number(p.refundedAmount ?? 0))
          ? Math.max(0, Math.round(Number(p.refundedAmount ?? 0) * 100))
          : 0;
        return sum + Math.max(0, amt - ref);
      }, 0);
      if (
        paidPaise <= 0 &&
        payments.some((p) => p.status === 'REFUNDED' || Number(p.refundedAmount ?? 0) > 0)
      ) {
        return 'Refunded';
      }
      if (typeof grandTotal === 'number' && Number.isFinite(grandTotal) && grandTotal > 0) {
        const totalPaise = Math.round(grandTotal * 100);
        return paidPaise >= totalPaise ? 'Paid' : paidPaise > 0 ? 'Partially Paid' : 'Pending';
      }
    }
    return 'Paid';
  }

  if (payments.some((p) => p.status === 'REFUNDED')) return 'Refunded';
  return 'Pending';
}

export function mapBackendPaymentMethodToUi(
  payments?: { method?: string }[]
): OrderCheckoutPaymentMethod {
  const first = payments?.[0]?.method;
  return first === 'PAY_AT_RESTAURANT' ? 'Pay at Restaurant' : 'Online Payment';
}

export function mapBackendSubscriptionStatusToUi(status?: string): SubscriptionStatus {
  switch ((status || '').toUpperCase()) {
    case 'ACTIVE':
    case 'TRIAL':
      return 'ACTIVE';
    case 'PAST_DUE':
      return 'EXPIRING SOON';
    case 'CANCELLED':
      return 'SUSPENDED';
    case 'EXPIRED':
    default:
      return 'INACTIVE';
  }
}

export function mapUiSubscriptionStatusToBackend(
  status: SubscriptionStatus
): 'ACTIVE' | 'PAST_DUE' | 'EXPIRED' | 'CANCELLED' {
  switch (status) {
    case 'ACTIVE':
      return 'ACTIVE';
    case 'EXPIRING SOON':
      return 'PAST_DUE';
    case 'SUSPENDED':
      return 'CANCELLED';
    case 'INACTIVE':
    default:
      return 'EXPIRED';
  }
}

export function extractOrderCancellationReason(dto: any): string | undefined {
  const history = Array.isArray(dto?.statusHistory) ? dto.statusHistory : [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i];
    const toStatus = String(entry?.toStatus ?? '').toUpperCase();
    const reason = typeof entry?.reason === 'string' ? entry.reason.trim() : '';
    if ((toStatus === 'CANCELLED' || toStatus === 'REJECTED') && reason.length > 0) {
      return reason;
    }
  }
  const direct = typeof dto?.cancellationReason === 'string' ? dto.cancellationReason.trim() : '';
  return direct || undefined;
}

export function mapBackendOrderToUi(dto: any): Order {
  const subtotal = Number(dto.subtotal ?? 0);
  const discountAmount = Number(dto.discountTotal ?? 0);
  const taxTotal = Number(dto.taxTotal ?? 0);
  const grandTotal = Number(dto.grandTotal ?? 0);
  const taxableBase = Math.max(0, subtotal - discountAmount);
  const taxRatePercent =
    taxableBase > 0 ? Math.round((taxTotal / taxableBase) * 10000) / 100 : 0;
  const cancellationReason = extractOrderCancellationReason(dto);

  const dtoPayments: any[] = Array.isArray(dto.payments) ? dto.payments : [];
  const computedPaid =
    dtoPayments
      .filter((p) => p?.status === 'SUCCEEDED' && !p?.isReconciliationExcess)
      .reduce((sum, p) => {
        const gross = Math.round(Number(p.amount ?? 0) * 100);
        const ref = Math.round(Number(p.refundedAmount ?? 0) * 100);
        return sum + Math.max(0, gross - Math.max(0, ref));
      }, 0) / 100;
  const computedRefunded = dtoPayments.reduce((sum, p) => {
    if (p?.status === 'REFUNDED') {
      const ref = Number(p.refundedAmount ?? 0);
      return sum + (ref > 0 ? ref : Number(p.amount ?? 0));
    }
    if (p?.status === 'SUCCEEDED') {
      return sum + Number(p.refundedAmount ?? 0);
    }
    return sum;
  }, 0);
  const computedExcess = dtoPayments
    .filter((p) => p?.status === 'SUCCEEDED' && Boolean(p?.isReconciliationExcess))
    .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

  const paidAmount =
    dto.paidAmount !== undefined && dto.paidAmount !== null
      ? Number(dto.paidAmount)
      : Math.round(computedPaid * 100) / 100;
  const remainingBalance =
    dto.remainingBalance !== undefined && dto.remainingBalance !== null
      ? Number(dto.remainingBalance)
      : Math.max(0, Math.round((grandTotal - paidAmount) * 100) / 100);
  const refundedAmount =
    dto.refundedAmount !== undefined && dto.refundedAmount !== null
      ? Number(dto.refundedAmount)
      : Math.round(computedRefunded * 100) / 100;
  const excessAmount =
    dto.excessAmount !== undefined && dto.excessAmount !== null
      ? Number(dto.excessAmount)
      : Math.round(computedExcess * 100) / 100;
  const hasReconciliationExcess =
    dto.hasReconciliationExcess !== undefined
      ? Boolean(dto.hasReconciliationExcess)
      : excessAmount > 0;

  const hasSucceededPayment = dtoPayments.some(
    (p) => p?.status === 'SUCCEEDED' && !p?.isReconciliationExcess
  );
  const hasFailedPayment =
    !hasSucceededPayment && dtoPayments.some((p) => p?.status === 'FAILED');

  const statusHistory = Array.isArray(dto.statusHistory)
    ? dto.statusHistory
        .filter((entry: any) => entry && typeof entry.toStatus === 'string')
        .map((entry: any) => ({
          id: typeof entry.id === 'string' ? entry.id : undefined,
          fromStatus: typeof entry.fromStatus === 'string' ? entry.fromStatus : null,
          toStatus: String(entry.toStatus).toUpperCase(),
          reason: typeof entry.reason === 'string' ? entry.reason : null,
          createdAt:
            typeof entry.createdAt === 'string' && entry.createdAt.trim()
              ? entry.createdAt
              : dto.createdAt ?? new Date().toISOString(),
        }))
    : undefined;

  const hasExplicitPrepEstimate =
    dto.estimatedPrepMinutes !== undefined &&
    dto.estimatedPrepMinutes !== null &&
    Number.isFinite(Number(dto.estimatedPrepMinutes));

  return {
    id: dto.id,
    orderNumber: dto.orderNumber ?? undefined,
    restaurantId: dto.restaurantId ?? dto.restaurant?.id ?? '',
    restaurantName: typeof dto.restaurant?.name === 'string' ? dto.restaurant.name : undefined,
    restaurantLogoUrl: dto.restaurant?.logoUrl ?? null,
    branchId: dto.branchId ?? dto.branch?.id ?? '',
    tableId: dto.diningTableId ?? dto.table?.id ?? '',
    tableNumber: dto.table?.tableCode ?? dto.diningTable?.tableCode ?? 'T01',
    customerSessionId: dto.guestSessionId ?? '',
    customerName: dto.customerName ?? undefined,
    customerPhone: dto.customerPhone ?? undefined,
    items: (dto.items ?? []).map((item: any) => ({
      id: item.id,
      menuItemId: item.menuItemId ?? item.id,
      name: item.name ?? item.itemNameSnapshot,
      basePrice: Number(item.unitPrice ?? 0),
      unitPrice: Number(item.unitPrice ?? 0),
      quantity: Number(item.quantity ?? 1),
      isVeg: Boolean(item.isVeg ?? true),
      selectedCustomizations: (item.modifiers ?? []).map((m: any) => ({
        groupId: m.id,
        groupName: m.modifierName ?? m.modifierNameSnapshot ?? 'Option',
        choiceId: m.id,
        choiceLabel: m.optionName ?? m.optionNameSnapshot ?? '',
        priceDelta: Number(m.priceDelta ?? 0),
      })),
      specialInstructions: item.notes ?? '',
    })),
    subtotal,
    discountAmount,
    taxRatePercent,
    taxAmount: taxTotal,
    totalAmount: grandTotal,
    status: mapBackendOrderStatusToUi(dto.status),
    backendStatus: typeof dto.status === 'string' ? dto.status.toUpperCase() : undefined,
    cancellationReason,
    statusHistory,
    paymentStatus: mapBackendPaymentsToUiStatus(dto.payments, grandTotal, dto.paymentStatus),
    hasFailedPayment,
    paidAmount,
    remainingBalance,
    refundedAmount,
    hasReconciliationExcess,
    excessAmount,
    orderPaymentMethod: mapBackendPaymentMethodToUi(dto.payments),
    estimatedPrepMinutes: hasExplicitPrepEstimate ? Number(dto.estimatedPrepMinutes) : 15,
    hasExplicitPrepEstimate,
    estimateUpdatedAt: typeof dto.estimateUpdatedAt === 'string' ? dto.estimateUpdatedAt : null,
    notes: typeof dto.notes === 'string' && dto.notes.trim() ? dto.notes.trim() : null,
    createdAt: dto.createdAt ?? new Date().toISOString(),
    updatedAt: dto.updatedAt ?? dto.createdAt ?? new Date().toISOString(),
  };
}

export function mapBackendMenuToUi(
  restaurantId: string,
  catalogDto: any
): {
  categories: string[];
  menuItems: MenuItem[];
  categoryIdByName: Record<string, string>;
} {
  const categories: string[] = [];
  const categoryIdByName: Record<string, string> = {};
  const menuItems: MenuItem[] = [];

  for (const cat of catalogDto?.categories ?? []) {
    categories.push(cat.name);
    categoryIdByName[cat.name] = cat.id;

    for (const item of cat.items ?? []) {
      const customizations: CustomizationGroup[] = (item.modifierGroups ?? []).map((mg: any) => {
        const group = mg.modifierGroup ?? mg;
        return {
          id: group.id,
          name: group.name,
          type: Number(group.maxSelect ?? 1) > 1 ? 'multiple' : 'single',
          required: Boolean(group.isRequired || Number(group.minSelect ?? 0) >= 1),
          choices: (group.options ?? []).map((opt: any) => ({
            id: opt.id,
            label: opt.name,
            priceDelta: Number(opt.priceDelta ?? 0),
          })),
        };
      });

      menuItems.push({
        id: item.id,
        restaurantId,
        name: item.name,
        description: item.description ?? '',
        imageUrl: item.imageUrl ?? '',
        price: Number(item.price ?? 0),
        category: cat.name,
        isVeg: Boolean(item.isVeg),
        available: item.availabilityStatus === 'AVAILABLE' || item.isOrderable === true,
        prepTimeMinutes: 15,
        customizations,
      });
    }
  }

  return { categories, menuItems, categoryIdByName };
}

export function mapBackendTableToUi(restaurantId: string, dto: any): DiningTable {
  const activeQr = dto.qrTokens?.[0];
  let status: DiningTable['status'] = 'Available';
  if (dto.occupancyStatus === 'RESERVED') {
    status = 'Reserved';
  } else if (dto.occupancyStatus === 'OCCUPIED') {
    status = 'Occupied';
  } else if (dto.occupancyStatus === 'AVAILABLE') {
    status = dto.status === 'ACTIVE' ? 'Available' : 'Reserved';
  } else {
    status = dto.status === 'ACTIVE' ? 'Available' : 'Reserved';
  }

  return {
    id: dto.id,
    restaurantId,
    branchId: dto.branchId ?? dto.branch?.id ?? '',
    tableNumber: dto.tableCode,
    section: dto.displayName ?? 'Main Dining',
    capacity: Number(dto.capacity ?? 4),
    status,
    qrVersion: 1,
    qrGeneratedAt: activeQr?.createdAt ?? dto.createdAt ?? new Date().toISOString(),
  };
}

function mapBackendAccountStatusToUi(accountStatus?: string, status?: string): RestaurantStatus {
  const normalized = String(accountStatus || status || 'ACTIVE').toUpperCase();
  switch (normalized) {
    case 'SETUP_PENDING':
      return 'Setup Pending';
    case 'SUSPENDED':
      return 'Suspended';
    case 'INACTIVE':
      return 'Inactive';
    case 'ACTIVE':
    default:
      return 'Active';
  }
}

export function mapUiAccountStatusToBackend(
  status: RestaurantStatus
): 'ACTIVE' | 'INACTIVE' | 'SETUP_PENDING' | 'SUSPENDED' {
  switch (status) {
    case 'Setup Pending':
      return 'SETUP_PENDING';
    case 'Suspended':
      return 'SUSPENDED';
    case 'Inactive':
      return 'INACTIVE';
    case 'Active':
    default:
      return 'ACTIVE';
  }
}

function mapBackendSubscriptionPaymentStatusToUi(status?: string): SubscriptionPaymentStatus {
  switch ((status || '').toUpperCase()) {
    case 'OVERDUE':
      return 'Overdue';
    case 'PENDING':
      return 'Pending';
    case 'PAID':
    default:
      return 'Paid';
  }
}

export function mapBackendRestaurantToUi(dto: any, existing?: Restaurant): Restaurant {
  const rawSubs = Array.isArray(dto.subscriptions) ? dto.subscriptions : [];
  const latestSub = dto.currentSubscription ?? rawSubs[0];
  const planNameRaw = latestSub?.plan?.name ?? 'Professional';
  const subscriptionPlan: SubscriptionPlan =
    planNameRaw === 'Basic' || planNameRaw === 'Enterprise' ? planNameRaw : 'Professional';

  const initials = (dto.name || 'SR')
    .trim()
    .split(/\s+/)
    .map((w: string) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const canonicalRestaurantId = String(dto.id);
  const publicRestaurantId =
    typeof dto.publicId === 'string' && dto.publicId.trim().length > 0
      ? dto.publicId.trim()
      : existing?.publicId && existing.publicId.trim().length > 0
      ? existing.publicId.trim()
      : undefined;
  const displayRefId = publicRestaurantId ?? canonicalRestaurantId;
  const branches = (dto.branches ?? []).map((b: any, idx: number) => ({
    id: b.id,
    restaurantId: canonicalRestaurantId,
    name: b.name,
    address: b.addressLine1 ?? '',
    city: b.city ?? '',
    phone: dto.contactPhone ?? existing?.phone ?? '',
    isMain: idx === 0,
  }));

  const hasExplicitTaxRules = Array.isArray(dto.taxRules);
  const taxTotalPercent = hasExplicitTaxRules
    ? dto.taxRules.reduce(
        (sum: number, tr: any) =>
          (tr.calculationType ?? 'PERCENTAGE') === 'PERCENTAGE' && (tr.isActive ?? true)
            ? sum + Number(tr.rate)
            : sum,
        0
      )
    : undefined;

  const ownerMembership = (dto.memberships ?? []).find((m: any) => m.role === 'OWNER');
  const latestBillingCycle =
    String(latestSub?.billingCycle || latestSub?.plan?.billingPeriod || '').toUpperCase() === 'ANNUAL'
      ? 'Annual'
      : 'Monthly';
  const catalogMonthly = Number(latestSub?.plan?.price ?? existing?.monthlyPriceInr ?? 4499);
  const catalogAnnual = Number(
    latestSub?.plan?.annualPrice ?? existing?.customAnnualPriceInr ?? catalogMonthly * 10
  );
  const customMonthlyPriceInr =
    latestSub?.customMonthlyPrice != null
      ? Number(latestSub.customMonthlyPrice)
      : catalogMonthly;
  const customAnnualPriceInr =
    latestSub?.customAnnualPrice != null
      ? Number(latestSub.customAnnualPrice)
      : catalogAnnual;
  const hasCustomPricing =
    (latestSub?.customMonthlyPrice != null && customMonthlyPriceInr !== catalogMonthly) ||
    (latestSub?.customAnnualPrice != null && customAnnualPriceInr !== catalogAnnual) ||
    Boolean(existing?.hasCustomPricing && latestSub?.customMonthlyPrice == null);

  const subscriptionBillingHistory: SubscriptionInvoice[] =
    rawSubs.length > 0
      ? rawSubs.map((sub: any) => {
          const subPlanName: SubscriptionPlan =
            sub.plan?.name === 'Basic' || sub.plan?.name === 'Enterprise'
              ? sub.plan.name
              : 'Professional';
          const cycle =
            String(sub.billingCycle || sub.plan?.billingPeriod || '').toUpperCase() === 'ANNUAL'
              ? 'Annual'
              : 'Monthly';
          const baseMo = Number(sub.plan?.price ?? catalogMonthly);
          const baseYr = Number(sub.plan?.annualPrice ?? baseMo * 10);
          const effectiveMo =
            sub.customMonthlyPrice != null ? Number(sub.customMonthlyPrice) : baseMo;
          const effectiveYr =
            sub.customAnnualPrice != null ? Number(sub.customAnnualPrice) : baseYr;
          return {
            id: sub.invoiceRef ?? sub.id ?? `INV-SUB-${displayRefId.slice(0, 6)}`,
            date: sub.createdAt
              ? new Date(sub.createdAt).toISOString().slice(0, 10)
              : sub.startsAt
              ? new Date(sub.startsAt).toISOString().slice(0, 10)
              : new Date().toISOString().slice(0, 10),
            description:
              sub.providerReference ||
              `${subPlanName} Plan — ${cycle} Billing${
                sub.customMonthlyPrice != null || sub.customAnnualPrice != null ? ' (Custom)' : ''
              }`,
            amountInr: cycle === 'Annual' ? effectiveYr : effectiveMo,
            billingCycle: cycle,
            status: mapBackendSubscriptionPaymentStatusToUi(sub.paymentStatus),
          };
        })
      : existing?.subscriptionBillingHistory ?? [];

  return {
    id: canonicalRestaurantId,
    publicId: publicRestaurantId,
    slug: dto.slug,
    name: dto.name,
    logoText: existing?.logoText ?? initials,
    logoColor: existing?.logoColor ?? '#087F5B',
    logoImageUrl:
      dto.logoUrl === null
        ? undefined
        : dto.logoUrl !== undefined
        ? dto.logoUrl
        : existing?.logoImageUrl,
    businessType: dto.businessType ?? existing?.businessType ?? 'Dining Restaurant',
    email: dto.contactEmail ?? ownerMembership?.user?.email ?? existing?.email ?? '',
    phone: dto.contactPhone ?? existing?.phone ?? '',
    address: branches[0]?.address ?? dto.branches?.[0]?.addressLine1 ?? existing?.address ?? '',
    city: branches[0]?.city ?? dto.branches?.[0]?.city ?? existing?.city ?? '',
    state: dto.branches?.[0]?.state ?? existing?.state ?? '',
    country: existing?.country ?? 'India',
    postalCode: dto.branches?.[0]?.pincode ?? existing?.postalCode ?? '',
    ownerName: ownerMembership?.user?.displayName ?? existing?.ownerName ?? 'Owner',
    ownerEmail: ownerMembership?.user?.email ?? existing?.ownerEmail ?? '',
    ownerPhone: dto.ownerPhone ?? existing?.ownerPhone ?? '',
    subscriptionPlan,
    billingCycle: latestBillingCycle,
    subscriptionStartDate: latestSub?.startsAt
      ? new Date(latestSub.startsAt).toISOString().slice(0, 10)
      : existing?.subscriptionStartDate ?? new Date().toISOString().slice(0, 10),
    subscriptionExpiryDate: latestSub?.endsAt
      ? new Date(latestSub.endsAt).toISOString().slice(0, 10)
      : existing?.subscriptionExpiryDate ?? new Date().toISOString().slice(0, 10),
    subscriptionStatus: mapBackendSubscriptionStatusToUi(latestSub?.status),
    subscriptionPaymentStatus: mapBackendSubscriptionPaymentStatusToUi(latestSub?.paymentStatus),
    monthlyPriceInr: customMonthlyPriceInr,
    customMonthlyPriceInr,
    customAnnualPriceInr,
    hasCustomPricing,
    subscriptionBillingHistory,
    status: mapBackendAccountStatusToUi(dto.accountStatus, dto.status),
    registeredAt: dto.createdAt
      ? new Date(dto.createdAt).toISOString().slice(0, 10)
      : existing?.registeredAt ?? new Date().toISOString().slice(0, 10),
    inviteToken: dto.inviteToken ?? existing?.inviteToken ?? '',
    inviteSetupCompleted:
      typeof dto.inviteSetupCompleted === 'boolean'
        ? dto.inviteSetupCompleted
        : existing?.inviteSetupCompleted ?? true,
    mustChangePassword:
      typeof dto.mustChangePassword === 'boolean'
        ? dto.mustChangePassword
        : existing?.mustChangePassword ?? false,
    emailVerified: true,
    branches: branches.length > 0 ? branches : existing?.branches ?? [],
    paymentConfig: dto.paymentConfig ?? existing?.paymentConfig ?? null,
    analytics: dto.analytics
      ? {
          tableCount: Number(dto.analytics.tableCount ?? 0),
          orderCount: Number(dto.analytics.orderCount ?? 0),
          orderRevenue: Number(dto.analytics.orderRevenue ?? 0),
        }
      : existing?.analytics,
    settings: {
      operatingHours: existing?.settings.operatingHours ?? '11:00 AM – 11:00 PM (Daily)',
      taxRatePercent:
        taxTotalPercent !== undefined ? taxTotalPercent : existing?.settings.taxRatePercent ?? 5,
      taxLabel: existing?.settings.taxLabel ?? 'GST',
      currencySymbol: dto.currencySymbol ?? existing?.settings.currencySymbol ?? '₹',
      currencyCode: dto.currencyCode ?? existing?.settings.currencyCode ?? 'INR',
      autoAcceptOrders: existing?.settings.autoAcceptOrders ?? false,
      estimatedPrepBufferMin: existing?.settings.estimatedPrepBufferMin ?? 3,
      welcomeMessage: existing?.settings.welcomeMessage ?? `Welcome to ${dto.name}.`,
      payAtRestaurantEnabled: Boolean(dto.payAtRestaurantEnabled),
      customerSettings: {
        guestOrderingEnabled: existing?.settings.customerSettings?.guestOrderingEnabled ?? true,
        customerNameRequirement:
          existing?.settings.customerSettings?.customerNameRequirement ?? 'Mandatory',
        mobileNumberRequirement:
          existing?.settings.customerSettings?.mobileNumberRequirement ?? 'Mandatory',
        otpVerificationEnabled:
          typeof dto.otpVerificationEnabled === 'boolean'
            ? dto.otpVerificationEnabled
            : existing?.settings.customerSettings?.otpVerificationEnabled ?? false,
        waiterApprovalRequired: existing?.settings.customerSettings?.waiterApprovalRequired ?? false,
      },
    },
  };
}

export function mapBackendPlansToUi(
  planDtos: any[],
  existingCatalog: SubscriptionPlanConfig[]
): {
  planCatalog: SubscriptionPlanConfig[];
  planIdByCode: Record<string, string>;
} {
  const planIdByCode: Record<string, string> = {};
  const byCode = new Map<string, any>();

  for (const dto of planDtos ?? []) {
    if (dto?.code && dto?.id) {
      const code = String(dto.code).toUpperCase();
      planIdByCode[code] = dto.id;
      byCode.set(code, dto);
    }
  }

  const planCatalog = existingCatalog.map((planCfg) => {
    const code = planCfg.name.toUpperCase();
    const remote = byCode.get(code);
    if (!remote) return planCfg;

    const remotePrice = Number(remote.price);
    const featureConfig = (remote.featureConfig ?? {}) as {
      maxTables?: number;
      maxBranches?: number;
    };

    const isAnnual = String(remote.billingPeriod || '').toUpperCase() === 'ANNUAL';
    const monthlyPriceInr =
      Number.isFinite(remotePrice) && remotePrice >= 0
        ? isAnnual
          ? Math.round(remotePrice / 10)
          : remotePrice
        : planCfg.monthlyPriceInr;
    const annualPriceInr =
      remote.annualPrice != null && Number.isFinite(Number(remote.annualPrice))
        ? Number(remote.annualPrice)
        : Number.isFinite(remotePrice) && remotePrice >= 0
        ? isAnnual
          ? remotePrice
          : remotePrice * 10
        : planCfg.annualPriceInr;

    return {
      ...planCfg,
      monthlyPriceInr,
      annualPriceInr,
      maxBranches:
        typeof featureConfig.maxBranches === 'number'
          ? featureConfig.maxBranches
          : planCfg.maxBranches,
      maxTables:
        typeof featureConfig.maxTables === 'number' ? featureConfig.maxTables : planCfg.maxTables,
    };
  });

  return { planCatalog, planIdByCode };
}

export function mapBackendAuditLogsToUiActivities(auditLogItems: any[]): PlatformActivity[] {
  return (auditLogItems ?? []).map((log: any, index: number) => {
    const metadataSummary =
      log?.metadata && typeof log.metadata === 'object'
        ? Object.entries(log.metadata)
            .slice(0, 3)
            .map(([k, v]) => `${k}: ${String(v)}`)
            .join(' · ')
        : '';

    return {
      id: log.id ?? `audit-${log.createdAt ?? Date.now()}-${index}`,
      timestamp: log.createdAt ?? new Date().toISOString(),
      restaurantName: log.restaurant?.name ?? 'ServeQR Platform',
      action: String(log.action ?? 'PLATFORM_EVENT').replace(/_/g, ' '),
      detail:
        metadataSummary ||
        `${log.entityType ?? 'Entity'}${log.actorUser?.email ? ` by ${log.actorUser.email}` : ''}`,
    };
  });
}
