import { OrderStatus, Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';

const CUSTOMER_STAGE_LABELS: Record<OrderStatus, { label: string; stepIndex: number }> = {
  [OrderStatus.AWAITING_PAYMENT]: { label: 'Awaiting Payment', stepIndex: -1 },
  [OrderStatus.PENDING]: { label: 'Order Placed', stepIndex: 0 },
  [OrderStatus.ACCEPTED]: { label: 'Order Accepted', stepIndex: 1 },
  [OrderStatus.PREPARING]: { label: 'Preparing', stepIndex: 2 },
  [OrderStatus.READY]: { label: 'Ready', stepIndex: 3 },
  [OrderStatus.SERVED]: { label: 'Served', stepIndex: 4 },
  [OrderStatus.REJECTED]: { label: 'Rejected', stepIndex: -1 },
  [OrderStatus.CANCELLED]: { label: 'Cancelled', stepIndex: -1 },
};

export function mapOrderStatusToCustomerStage(status: OrderStatus) {
  return CUSTOMER_STAGE_LABELS[status];
}

/**
 * Generates a unique human-readable order number (e.g. Order 1, Order 2) inside a transaction.
 * Uses the global PostgreSQL sequence `customer_order_seq` for lock-free concurrency.
 */
export async function generateNextOrderNumber(tx: Prisma.TransactionClient): Promise<string> {
  if (typeof (tx as any).$queryRaw === 'function') {
    const rows = await (tx as any).$queryRaw<Array<{ seq: bigint | number | string }>>`
      SELECT nextval('customer_order_seq')::bigint AS seq
    `;
    const rawSeq = rows?.[0]?.seq;
    if (rawSeq !== undefined && rawSeq !== null) {
      return `Order ${rawSeq.toString()}`;
    }
  }

  // Fallback only for partial unit-test transaction mocks without $queryRaw
  const latestOrder = await tx.customerOrder.findFirst({
    where: {
      OR: [
        { orderNumber: { startsWith: 'Order ' } },
        { orderNumber: { startsWith: '#' } },
        { orderNumber: { startsWith: 'SQ-' } },
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { orderNumber: 'desc' }],
    select: { orderNumber: true },
  });

  let nextSeq = 1;
  if (latestOrder?.orderNumber) {
    const match = latestOrder.orderNumber.match(/^(?:Order\s+|#|SQ-)(\d+)$/);
    if (match) {
      nextSeq = Math.max(1, parseInt(match[1], 10) + 1);
    }
  }

  return `Order ${nextSeq}`;
}

/**
 * Computes authoritative collected balance, refund total, and excess reconciliation metrics
 * from persisted payments.
 * Excess or closed-order captures awaiting manual reconciliation are excluded from normal
 * collected order balance (`isReconciliationExcess = true`).
 */
export function summarizeOrderPayments(
  payments: any[] | undefined,
  grandTotal: Prisma.Decimal | string | number
) {
  const list = Array.isArray(payments) ? payments : [];
  const totalDec = new Decimal(grandTotal ?? 0);
  const totalPaise = totalDec.times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();

  let paidPaise = 0;
  let totalRefundedPaise = 0;
  let excessPaise = 0;
  let hasReconciliationExcess = false;
  let hasRefundedStatus = false;

  const toPaiseVal = (v: unknown) =>
    new Decimal((v as Prisma.Decimal | string | number) ?? 0)
      .times(100)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toNumber();

  for (const p of list) {
    if (!p) continue;
    if (p.status === 'SUCCEEDED') {
      const grossPaise = toPaiseVal(p.amount ?? 0);
      const refPaise = Math.min(grossPaise, Math.max(0, toPaiseVal(p.refundedAmount ?? 0)));
      if (p.isReconciliationExcess) {
        hasReconciliationExcess = true;
        excessPaise += Math.max(0, grossPaise - refPaise);
      } else {
        paidPaise += Math.max(0, grossPaise - refPaise);
      }
      totalRefundedPaise += refPaise;
    } else if (p.status === 'REFUNDED') {
      hasRefundedStatus = true;
      const grossPaise = toPaiseVal(p.amount ?? 0);
      const explicitRefPaise = toPaiseVal(p.refundedAmount ?? 0);
      totalRefundedPaise += explicitRefPaise > 0 ? Math.min(grossPaise, explicitRefPaise) : grossPaise;
    }
  }

  const remainingPaise = Math.max(0, totalPaise - paidPaise);
  const paymentStatus =
    paidPaise <= 0
      ? hasRefundedStatus || totalRefundedPaise > 0
        ? 'REFUNDED'
        : 'UNPAID'
      : remainingPaise === 0
      ? 'PAID'
      : 'PARTIALLY_PAID';

  return {
    paidAmount: new Decimal(paidPaise).div(100).toFixed(2),
    remainingBalance: new Decimal(remainingPaise).div(100).toFixed(2),
    refundedAmount: new Decimal(totalRefundedPaise).div(100).toFixed(2),
    hasReconciliationExcess,
    excessAmount: new Decimal(excessPaise).div(100).toFixed(2),
    paymentStatus,
  };
}

/**
 * Shared serializer for CustomerOrder payloads across Guest and Restaurant/KDS endpoints.
 */
export function serializeOrder(order: any) {
  const paymentSummary = summarizeOrderPayments(order.payments, order.grandTotal);
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    diningTableId: order.diningTableId,
    guestSessionId: order.guestSessionId,
    idempotencyKey: order.payments?.[0]?.idempotencyKey ?? null,
    status: order.status,
    paymentStatus: paymentSummary.paymentStatus,
    paidAmount: paymentSummary.paidAmount,
    remainingBalance: paymentSummary.remainingBalance,
    refundedAmount: paymentSummary.refundedAmount,
    hasReconciliationExcess: paymentSummary.hasReconciliationExcess,
    excessAmount: paymentSummary.excessAmount,
    customerStage: mapOrderStatusToCustomerStage(order.status),
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    subtotal: new Decimal(order.subtotal).toFixed(2),
    taxTotal: new Decimal(order.taxTotal).toFixed(2),
    discountTotal: new Decimal(order.discountTotal).toFixed(2),
    grandTotal: new Decimal(order.grandTotal).toFixed(2),
    estimatedPrepMinutes: order.estimatedPrepMinutes,
    estimateUpdatedAt: order.estimateUpdatedAt ?? null,
    notes: order.notes ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    restaurant: order.restaurant
      ? {
          id: order.restaurant.id,
          publicId: order.restaurant.publicId ?? undefined,
          name: order.restaurant.name,
          slug: order.restaurant.slug,
          logoUrl: order.restaurant.logoUrl,
        }
      : undefined,
    branch: order.branch
      ? { id: order.branch.id, name: order.branch.name }
      : undefined,
    table: order.diningTable
      ? {
          id: order.diningTable.id,
          tableCode: order.diningTable.tableCode,
          displayName: order.diningTable.displayName,
        }
      : undefined,
    items: (order.items ?? []).map((item: any) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      name: item.itemNameSnapshot,
      quantity: item.quantity,
      unitPrice: new Decimal(item.unitPrice).toFixed(2),
      lineTotal: new Decimal(item.lineTotal).toFixed(2),
      modifiers: (item.modifiers ?? []).map((mod: any) => ({
        id: mod.id,
        modifierName: mod.modifierNameSnapshot,
        optionName: mod.optionNameSnapshot,
        priceDelta: new Decimal(mod.priceDelta).toFixed(2),
      })),
    })),
    taxLines: (order.taxLines ?? []).map((tl: any) => ({
      id: tl.id,
      taxName: tl.taxNameSnapshot,
      rate: new Decimal(tl.rateSnapshot).toFixed(2),
      taxableAmount: new Decimal(tl.taxableAmount).toFixed(2),
      taxAmount: new Decimal(tl.taxAmount).toFixed(2),
    })),
    payments: (order.payments ?? []).map((p: any) => ({
      id: p.id,
      provider: p.provider,
      method: p.method,
      status: p.status,
      amount: new Decimal(p.amount).toFixed(2),
      currency: p.currency,
      isReconciliationExcess: Boolean(p.isReconciliationExcess),
      refundedAmount: new Decimal(p.refundedAmount ?? 0).toFixed(2),
      refundedAt: p.refundedAt ?? null,
      reservedUntil: p.reservedUntil ?? null,
      verifiedAt: p.verifiedAt,
    })),
    statusHistory: order.statusHistory ?? [],
  };
}
