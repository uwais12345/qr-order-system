import crypto from 'crypto';
import {
  GuestSessionStatus,
  MerchantOnboardingStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RouteSettlementStatus,
  RouteTransferStatus,
  TableOccupancyStatus,
} from '@prisma/client';
import { Decimal } from 'decimal.js';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { recordAuditLog } from '../../utils/audit.js';
import { summarizeOrderPayments } from '../../utils/orderHelpers.js';
import { realtimeEmitter } from '../../realtime/realtimeEmitter.js';
import { GuestSessionContext } from '../../types/express.js';
import { invalidateGuestMenuCache } from '../guest/guestSession.service.js';
import { PaymentGatewayAdapter, paymentGatewayAdapter } from './paymentProvider.js';
import {
  CreateGatewayOrderInput,
  RecordGuestPaymentFailureInput,
  SettleCombinedOfflinePaymentInput,
  SettleOfflinePaymentInput,
  VerifyGatewayPaymentInput,
} from './payment.schema.js';
import {
  calculateRouteTransferSplit,
  evaluateGuestPaymentMethods,
  mapRazorpayActivationStatus,
} from './paymentValidation.service.js';

interface RazorpayWebhookPayload {
  event: string;
  account_id?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        error_description?: string;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
      };
    };
    transfer?: {
      entity?: {
        id?: string;
        source?: string;
        recipient?: string;
        amount?: number;
        currency?: string;
        status?: string;
        settlement_status?: string;
        recipient_settlement_id?: string;
        error?: { description?: string; reason?: string };
      };
    };
    settlement?: {
      entity?: {
        id?: string;
        status?: string;
      };
    };
    account?: {
      entity?: {
        id?: string;
        status?: string;
      };
    };
    product?: {
      entity?: {
        id?: string;
        account_id?: string;
        product_name?: string;
        activation_status?: string;
        requirements?: unknown[];
      };
    };
  };
}

const GATEWAY_RESERVATION_TTL_MS = 15 * 60 * 1000;

const TERMINAL_OR_CANCELED_ORDER_STATUSES = new Set<OrderStatus>([
  OrderStatus.CANCELLED,
  OrderStatus.REJECTED,
]);

function isUniqueConstraintError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: unknown }).code === 'P2002');
}

function isOrderPaymentInvariantError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: unknown; meta?: { code?: unknown } };
  return (
    anyErr.code === 'P2004' ||
    anyErr.meta?.code === '23514' ||
    (err instanceof Error && err.message.includes('Order payment total exceeds grand_total'))
  );
}

function toPaise(amount: Prisma.Decimal | string | number): number {
  return new Decimal(amount).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

function paiseToDecimalString(paise: number): string {
  return new Decimal(Math.max(0, paise)).div(100).toFixed(2);
}

async function lockOrderRow(tx: any, orderId: string): Promise<void> {
  if (typeof tx?.$queryRaw === 'function') {
    await tx.$queryRaw`
      SELECT id
      FROM customer_orders
      WHERE id = ${orderId}
      FOR UPDATE
    `;
  }
}

function computeOrderPaymentLedger(
  payments: any[] | undefined | null,
  grandTotal: Prisma.Decimal | string | number | undefined,
  now: Date,
  excludePaymentId?: string
) {
  const safePayments = Array.isArray(payments) ? payments : [];
  const grandTotalPaise =
    grandTotal !== undefined && grandTotal !== null ? toPaise(grandTotal) : 0;
  let collectedPaise = 0;
  let activeReservedPaise = 0;

  for (const p of safePayments) {
    if (!p || p.id === excludePaymentId) continue;
    if (p.status === PaymentStatus.SUCCEEDED && !p.isReconciliationExcess) {
      const grossPaise = toPaise(p.amount ?? 0);
      const refundedPaise = Math.min(
        grossPaise,
        Math.max(0, toPaise((p as any).refundedAmount ?? 0))
      );
      collectedPaise += Math.max(0, grossPaise - refundedPaise);
      continue;
    }
    if (
      p.method === PaymentMethod.ONLINE &&
      (p.status === PaymentStatus.PENDING || p.status === PaymentStatus.INITIATED) &&
      p.reservedUntil &&
      new Date(p.reservedUntil) > now
    ) {
      activeReservedPaise += toPaise(p.amount ?? 0);
    }
  }

  const remainingBalancePaise = Math.max(0, grandTotalPaise - collectedPaise);
  const remainingReservablePaise = Math.max(
    0,
    grandTotalPaise - collectedPaise - activeReservedPaise
  );

  return {
    grandTotalPaise,
    collectedPaise,
    activeReservedPaise,
    remainingBalancePaise,
    remainingReservablePaise,
  };
}

async function expireStaleGatewayReservations(
  tx: any,
  orderId: string,
  now: Date,
  existingPayments?: any[]
): Promise<boolean> {
  if (Array.isArray(existingPayments)) {
    const hasExpired = existingPayments.some(
      (p) =>
        p &&
        p.method === PaymentMethod.ONLINE &&
        (p.status === PaymentStatus.INITIATED || p.status === PaymentStatus.PENDING) &&
        p.reservedUntil &&
        new Date(p.reservedUntil) <= now
    );
    if (!hasExpired) {
      return false;
    }
  }
  if (typeof tx?.payment?.updateMany === 'function') {
    await tx.payment.updateMany({
      where: {
        orderId,
        method: PaymentMethod.ONLINE,
        status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] },
        reservedUntil: { lte: now },
      },
      data: {
        status: PaymentStatus.FAILED,
        reservedUntil: null,
        failureReason: 'Payment reservation expired before confirmation',
      },
    });
    return true;
  }
  return false;
}

async function atomicTransitionPaymentStatus(
  tx: any,
  params: {
    id: string;
    allowedStatuses: PaymentStatus[];
    data: Record<string, unknown>;
  }
) {
  if (typeof tx.payment?.updateMany === 'function') {
    const res = await tx.payment.updateMany({
      where: {
        id: params.id,
        status: { in: params.allowedStatuses },
      },
      data: params.data,
    });
    if (!res || res.count === 0) {
      return null;
    }
    if (typeof tx.payment?.findUnique === 'function') {
      return tx.payment.findUnique({ where: { id: params.id } });
    }
    return { id: params.id, ...params.data };
  }

  return tx.payment.update({
    where: { id: params.id },
    data: params.data,
  });
}

export class PaymentService {
  constructor(private readonly gateway: PaymentGatewayAdapter = paymentGatewayAdapter) {}

  async createGatewayOrder(guestSession: GuestSessionContext, input: CreateGatewayOrderInput) {
    if (!env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED) {
      throw new BadRequestError(
        'Customer online payments are currently disabled. Please pay at the restaurant.'
      );
    }

    const now = new Date();
    const requestedPaiseInput =
      input.amount !== undefined ? toPaise(input.amount) : undefined;
    if (requestedPaiseInput !== undefined && requestedPaiseInput <= 0) {
      throw new BadRequestError('Payment amount must be positive');
    }

    const runReservationStep = async (tx: any) => {
      await lockOrderRow(tx, input.orderId);

      const order = await tx.customerOrder.findFirst({
        where: { id: input.orderId, guestSessionId: guestSession.id },
        include: {
          payments: { orderBy: { createdAt: 'desc' } },
          restaurant: { include: { paymentConfig: true } },
        },
      });

      if (!order) {
        throw new NotFoundError('Order not found for your guest session');
      }

      if (order.status === OrderStatus.REJECTED || order.status === OrderStatus.CANCELLED) {
        throw new BadRequestError(`Cannot initiate payment for a ${order.status.toLowerCase()} order`);
      }

      await expireStaleGatewayReservations(tx, order.id, now, order.payments);
      const queriedPayments =
        typeof tx.payment?.findMany === 'function'
          ? await tx.payment.findMany({
              where: { orderId: order.id },
              orderBy: { createdAt: 'desc' },
            })
          : undefined;
      const currentPayments = Array.isArray(queriedPayments)
        ? queriedPayments
        : (order.payments ?? []);

      // Resolve restaurant payment configuration strictly from server-side DB context
      const restaurantConfig =
        (order as any).restaurant?.paymentConfig ??
        (await tx.restaurantPaymentConfig?.findUnique?.({
          where: { restaurantId: order.restaurantId },
        }));

      const availability = evaluateGuestPaymentMethods({
        payAtRestaurantEnabled:
          (order as any).restaurant?.payAtRestaurantEnabled ?? guestSession.payAtRestaurantEnabled,
        paymentConfig: restaurantConfig ?? null,
      });

      if (!availability.onlinePaymentAvailable || !restaurantConfig?.linkedAccountId) {
        throw new BadRequestError(
          availability.unavailableReason ||
            'Online payment is not active or configured for this restaurant.'
        );
      }

      const ledger = computeOrderPaymentLedger(currentPayments, order.grandTotal, now);
      if (ledger.remainingBalancePaise <= 0) {
        throw new ConflictError('This order has already been paid');
      }

      // Handle explicit idempotencyKey deterministically:
      // - FAILED / expired -> deliberate 409 conflict (never crash with P2002)
      // - SUCCEEDED / REFUNDED -> deliberate 409 conflict (do not replay old captured/refunded order)
      // - Active un-expired INITIATED/PENDING with providerOrderRef -> idempotent replay
      const trimmedIdempotencyKey = input.idempotencyKey?.trim();
      const matchingByIdempotency = trimmedIdempotencyKey
        ? currentPayments.find((p: any) => p.idempotencyKey === trimmedIdempotencyKey)
        : undefined;
      if (matchingByIdempotency) {
        if (matchingByIdempotency.status === PaymentStatus.FAILED) {
          throw new ConflictError(
            'This payment attempt expired or failed. Start a new payment attempt with a fresh idempotency key.'
          );
        }
        if (
          matchingByIdempotency.status === PaymentStatus.SUCCEEDED ||
          matchingByIdempotency.status === PaymentStatus.REFUNDED
        ) {
          throw new ConflictError(
            'This idempotency key has already been consumed by a completed or refunded payment.'
          );
        }
        if (
          (matchingByIdempotency.status === PaymentStatus.INITIATED ||
            matchingByIdempotency.status === PaymentStatus.PENDING) &&
          matchingByIdempotency.providerOrderRef &&
          (!matchingByIdempotency.reservedUntil ||
            new Date(matchingByIdempotency.reservedUntil) > now)
        ) {
          const reusedPaise = toPaise(matchingByIdempotency.amount ?? order.grandTotal);
          const splitReused = calculateRouteTransferSplit(
            paiseToDecimalString(reusedPaise),
            restaurantConfig.platformFeeBps ?? 0
          );
          return {
            reusedResponse: {
              paymentId: matchingByIdempotency.id,
              orderId: order.id,
              orderNumber: order.orderNumber,
              provider: matchingByIdempotency.provider,
              keyId: env.RAZORPAY_KEY_ID,
              providerOrderId: matchingByIdempotency.providerOrderRef,
              linkedAccountId:
                matchingByIdempotency.linkedAccountId ?? restaurantConfig.linkedAccountId,
              amount: splitReused.grossAmountDecimal,
              amountPaise: splitReused.grossPaise,
              currency: matchingByIdempotency.currency,
            },
          };
        }
        throw new ConflictError(
          'A payment attempt with this idempotency key is already in progress. Please wait or use a new key.'
        );
      }

      const reusablePayment = currentPayments.find(
        (p: any) =>
          p.method === PaymentMethod.ONLINE &&
          p.providerOrderRef &&
          (p.status === PaymentStatus.INITIATED || p.status === PaymentStatus.PENDING) &&
          (!p.reservedUntil || new Date(p.reservedUntil) > now) &&
          (requestedPaiseInput === undefined || toPaise(p.amount) === requestedPaiseInput)
      );

      if (reusablePayment && reusablePayment.providerOrderRef) {
        const reusablePaise = toPaise(reusablePayment.amount);
        const splitReused = calculateRouteTransferSplit(
          paiseToDecimalString(reusablePaise),
          restaurantConfig.platformFeeBps ?? 0
        );
        return {
          reusedResponse: {
            paymentId: reusablePayment.id,
            orderId: order.id,
            orderNumber: order.orderNumber,
            provider: reusablePayment.provider,
            keyId: env.RAZORPAY_KEY_ID,
            providerOrderId: reusablePayment.providerOrderRef,
            linkedAccountId: reusablePayment.linkedAccountId ?? restaurantConfig.linkedAccountId,
            amount: splitReused.grossAmountDecimal,
            amountPaise: splitReused.grossPaise,
            currency: reusablePayment.currency,
          },
        };
      }

      const targetPaise =
        requestedPaiseInput !== undefined ? requestedPaiseInput : ledger.remainingReservablePaise;

      if (targetPaise > ledger.remainingBalancePaise) {
        throw new ConflictError(
          `Requested payment amount exceeds remaining unpaid balance (₹${paiseToDecimalString(
            ledger.remainingBalancePaise
          )})`
        );
      }

      if (targetPaise <= 0 || targetPaise > ledger.remainingReservablePaise) {
        throw new ConflictError(
          'Another online payment attempt is already reserving the remaining order balance. Complete it or wait until it expires.'
        );
      }

      const targetAmountDecimal = paiseToDecimalString(targetPaise);
      const split = calculateRouteTransferSplit(
        targetAmountDecimal,
        restaurantConfig.platformFeeBps ?? 0
      );
      if (split.transferAmountPaise <= 0) {
        throw new BadRequestError('Calculated merchant transfer amount must be positive.');
      }

      const holdHours = Math.max(0, restaurantConfig.settlementHoldHours ?? 0);
      const onHold = holdHours > 0;
      const reservedUntil = new Date(now.getTime() + GATEWAY_RESERVATION_TTL_MS);

      const pendingOnlineWithoutRef = currentPayments.find(
        (p: any) =>
          p.method === PaymentMethod.ONLINE &&
          !p.providerOrderRef &&
          p.status === PaymentStatus.INITIATED &&
          (!p.reservedUntil || new Date(p.reservedUntil) <= now)
      );

      const reservationRouteFields = {
        restaurantId: order.restaurantId,
        paymentConfigId: restaurantConfig.id,
        linkedAccountId: restaurantConfig.linkedAccountId,
        amount: targetAmountDecimal,
        transferAmount: split.transferAmountDecimal,
        platformFeeAmount: split.platformFeeDecimal,
        transferStatus: RouteTransferStatus.PENDING,
        settlementStatus: onHold ? RouteSettlementStatus.ON_HOLD : RouteSettlementStatus.PENDING,
        provider: this.gateway.providerName,
        status: PaymentStatus.PENDING,
        reservedUntil,
      };

      // When running inside a real DB transaction (tx.$queryRaw exists), reserve BEFORE external gateway call
      // so concurrent requests cannot double-reserve the same balance. For simple unit mocks without
      // $transaction/$queryRaw, retain direct fallback.
      let reservedPayment: any = null;
      if (typeof tx.$queryRaw === 'function') {
        if (pendingOnlineWithoutRef) {
          const claimed = await tx.payment.updateMany({
            where: {
              id: pendingOnlineWithoutRef.id,
              providerOrderRef: null,
              status: PaymentStatus.INITIATED,
            },
            data: reservationRouteFields,
          });
          if (claimed?.count === 1) {
            reservedPayment = await tx.payment.findUniqueOrThrow({
              where: { id: pendingOnlineWithoutRef.id },
            });
          }
        }
        if (!reservedPayment) {
          reservedPayment = await tx.payment.create({
            data: {
              orderId: order.id,
              method: PaymentMethod.ONLINE,
              currency: 'INR',
              idempotencyKey: input.idempotencyKey?.trim() || `pay_${crypto.randomUUID()}`,
              ...reservationRouteFields,
            },
          });
        }
      }

      return {
        reusedResponse: null,
        order,
        restaurantConfig,
        split,
        holdHours,
        onHold,
        reservedUntil,
        pendingOnlineWithoutRef,
        reservedPayment,
        targetAmountDecimal,
      };
    };

    let txReserved: any;
    try {
      txReserved =
        typeof prisma.$transaction === 'function'
          ? await prisma.$transaction(runReservationStep)
          : undefined;
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError(
          'Payment idempotency key was already consumed by another attempt; retry with a new key.'
        );
      }
      throw err;
    }
    const reserved = txReserved ?? (await runReservationStep(prisma));

    if (reserved.reusedResponse) {
      return reserved.reusedResponse;
    }

    const {
      order,
      restaurantConfig,
      split,
      holdHours,
      onHold,
      reservedUntil,
      pendingOnlineWithoutRef,
      reservedPayment,
      targetAmountDecimal,
    } = reserved as any;
    const onHoldUntil = onHold ? Math.floor(Date.now() / 1000) + holdHours * 3600 : undefined;

    let gatewayOrder: { providerOrderId: string; amountPaise: number; currency: string };
    try {
      gatewayOrder = await this.gateway.createOrder({
        amountPaise: split.grossPaise,
        currency: 'INR',
        receipt: order.orderNumber,
        notes: {
          orderId: order.id,
          restaurantId: order.restaurantId,
          linkedAccountId: restaurantConfig.linkedAccountId,
        },
        transfers: [
          {
            account: restaurantConfig.linkedAccountId,
            amountPaise: split.transferAmountPaise,
            currency: 'INR',
            onHold,
            onHoldUntil,
            notes: {
              orderId: order.id,
              restaurantId: order.restaurantId,
            },
          },
        ],
      });
    } catch (gatewayErr) {
      if (reservedPayment && typeof prisma.payment?.updateMany === 'function') {
        await prisma.payment.updateMany({
          where: {
            id: reservedPayment.id,
            status: PaymentStatus.PENDING,
            providerOrderRef: null,
          },
          data: {
            status: PaymentStatus.FAILED,
            reservedUntil: null,
            failureReason:
              gatewayErr instanceof Error ? gatewayErr.message : 'Gateway order creation failed',
          },
        });
      }
      throw gatewayErr;
    }

    if (reservedPayment) {
      const updatedPayment = await prisma.payment.update({
        where: { id: reservedPayment.id },
        data: { providerOrderRef: gatewayOrder.providerOrderId },
      });
      const payment = updatedPayment ?? reservedPayment;
      return {
        paymentId: payment.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        provider: payment.provider,
        keyId: env.RAZORPAY_KEY_ID,
        providerOrderId: gatewayOrder.providerOrderId,
        linkedAccountId: restaurantConfig.linkedAccountId,
        amount: new Decimal(payment.amount ?? targetAmountDecimal).toFixed(2),
        amountPaise: gatewayOrder.amountPaise,
        currency: payment.currency ?? 'INR',
      };
    }

    // Fallback for mocked unit tests without $transaction/$queryRaw
    const routeFields = {
      restaurantId: order.restaurantId,
      paymentConfigId: restaurantConfig.id,
      linkedAccountId: restaurantConfig.linkedAccountId,
      amount: targetAmountDecimal,
      transferAmount: split.transferAmountDecimal,
      platformFeeAmount: split.platformFeeDecimal,
      transferStatus: RouteTransferStatus.PENDING,
      settlementStatus: onHold ? RouteSettlementStatus.ON_HOLD : RouteSettlementStatus.PENDING,
      provider: this.gateway.providerName,
      providerOrderRef: gatewayOrder.providerOrderId,
      status: PaymentStatus.PENDING,
      reservedUntil,
    };

    let payment;
    if (pendingOnlineWithoutRef) {
      if (typeof prisma.payment.updateMany === 'function') {
        const claimed = await prisma.payment.updateMany({
          where: {
            id: pendingOnlineWithoutRef.id,
            providerOrderRef: null,
            status: PaymentStatus.INITIATED,
          },
          data: routeFields,
        });
        if (claimed.count === 0) {
          const winner = await prisma.payment.findUnique({
            where: { id: pendingOnlineWithoutRef.id },
          });
          if (winner?.providerOrderRef) {
            return {
              paymentId: winner.id,
              orderId: order.id,
              orderNumber: order.orderNumber,
              provider: winner.provider,
              keyId: env.RAZORPAY_KEY_ID,
              providerOrderId: winner.providerOrderRef,
              linkedAccountId: winner.linkedAccountId ?? restaurantConfig.linkedAccountId,
              amount: split.grossAmountDecimal,
              amountPaise: split.grossPaise,
              currency: winner.currency,
            };
          }
        }
        payment = await prisma.payment.findUniqueOrThrow({
          where: { id: pendingOnlineWithoutRef.id },
        });
      } else {
        payment = await prisma.payment.update({
          where: { id: pendingOnlineWithoutRef.id },
          data: routeFields,
        });
      }
    } else {
      payment = await prisma.payment.create({
        data: {
          orderId: order.id,
          method: PaymentMethod.ONLINE,
          currency: gatewayOrder.currency,
          idempotencyKey: input.idempotencyKey?.trim() || `pay_${crypto.randomUUID()}`,
          ...routeFields,
        },
      });
    }

    return {
      paymentId: payment.id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      provider: payment.provider,
      keyId: env.RAZORPAY_KEY_ID,
      providerOrderId: gatewayOrder.providerOrderId,
      linkedAccountId: restaurantConfig.linkedAccountId,
      amount: new Decimal(payment.amount).toFixed(2),
      amountPaise: gatewayOrder.amountPaise,
      currency: payment.currency,
    };
  }

  private async promoteOrderToKdsIfAwaitingPayment(
    tx: any,
    order: { id: string; status: OrderStatus; restaurantId: string },
    reason: string
  ): Promise<boolean> {
    if (order.status !== OrderStatus.AWAITING_PAYMENT) {
      return false;
    }

    if (typeof tx?.customerOrder?.updateMany === 'function') {
      const promoted = await tx.customerOrder.updateMany({
        where: {
          id: order.id,
          restaurantId: order.restaurantId,
          status: OrderStatus.AWAITING_PAYMENT,
        },
        data: { status: OrderStatus.PENDING },
      });
      if (promoted.count === 0) return false;
    } else if (typeof tx?.customerOrder?.update === 'function') {
      await tx.customerOrder.update({
        where: { id: order.id },
        data: { status: OrderStatus.PENDING },
      });
    } else {
      return false;
    }

    if (typeof tx?.orderStatusHistory?.create === 'function') {
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: OrderStatus.AWAITING_PAYMENT,
          toStatus: OrderStatus.PENDING,
          reason,
        },
      });
    }

    return true;
  }

  async verifyGatewayPayment(guestSession: GuestSessionContext, input: VerifyGatewayPaymentInput) {
    const order = await prisma.customerOrder.findFirst({
      where: { id: input.orderId, guestSessionId: guestSession.id },
      include: { payments: true },
    });

    if (!order) {
      throw new NotFoundError('Order not found for your guest session');
    }

    const payment = order.payments.find((p) => p.providerOrderRef === input.razorpayOrderId);
    if (!payment) {
      throw new NotFoundError('No matching payment attempt found for this order');
    }

    if (payment.status === PaymentStatus.REFUNDED) {
      throw new ConflictError('This payment has already been refunded');
    }

    if (payment.status === PaymentStatus.SUCCEEDED) {
      return {
        verified: true,
        idempotentReplay: true,
        payment: {
          id: payment.id,
          status: payment.status,
          method: payment.method,
          amount: new Decimal(payment.amount).toFixed(2),
          verifiedAt: payment.verifiedAt,
        },
      };
    }

    if ((payment.currency || 'INR').toUpperCase() !== 'INR') {
      throw new BadRequestError(`Unsupported payment currency: ${payment.currency}`);
    }

    const isSignatureValid = this.gateway.verifyCheckoutSignature({
      providerOrderId: input.razorpayOrderId,
      providerPaymentId: input.razorpayPaymentId,
      signature: input.razorpaySignature,
    });

    if (!isSignatureValid) {
      logger.warn(
        { orderId: order.id, paymentId: payment.id, providerOrderRef: input.razorpayOrderId },
        'Rejected payment verification due to invalid cryptographic signature'
      );
      throw new BadRequestError('Payment signature verification failed');
    }

    const now = new Date();
    const runVerifyDb = async (tx: any) => {
      await lockOrderRow(tx, order.id);

      // Re-fetch authoritative order and payment rows AFTER acquiring parent order lock
      const queriedLockedOrder =
        typeof tx.customerOrder?.findUnique === 'function'
          ? await tx.customerOrder.findUnique({
              where: { id: order.id },
              include: { payments: true },
            })
          : undefined;
      const lockedOrder = queriedLockedOrder ?? order;

      const queriedOrderPayments =
        typeof tx.payment?.findMany === 'function'
          ? await tx.payment.findMany({ where: { orderId: lockedOrder.id } })
          : undefined;
      const currentOrderPayments = Array.isArray(queriedOrderPayments)
        ? queriedOrderPayments
        : (lockedOrder.payments ?? []);

      const queriedLockedPayment =
        currentOrderPayments.find((p: any) => p.id === payment.id) ??
        (typeof tx.payment?.findUnique === 'function'
          ? await tx.payment.findUnique({ where: { id: payment.id } })
          : undefined);
      const lockedPayment = queriedLockedPayment ?? payment;

      if (lockedPayment.status === PaymentStatus.REFUNDED) {
        throw new ConflictError('This payment has already been refunded');
      }

      if (lockedPayment.status === PaymentStatus.SUCCEEDED) {
        return {
          lockedOrder,
          updated: lockedPayment,
          promotedToKds: false,
          idempotentReplay: true,
          paymentSummary: summarizeOrderPayments(
            currentOrderPayments,
            lockedOrder.grandTotal ?? lockedPayment.amount
          ),
        };
      }

      const paymentPaise = toPaise(lockedPayment.amount);
      const effectiveGrandTotal =
        lockedOrder.grandTotal !== undefined && lockedOrder.grandTotal !== null
          ? lockedOrder.grandTotal
          : lockedPayment.amount;
      const ledger = computeOrderPaymentLedger(
        currentOrderPayments,
        effectiveGrandTotal,
        now,
        lockedPayment.id
      );

      const isClosedOrder = TERMINAL_OR_CANCELED_ORDER_STATUSES.has(lockedOrder.status);
      const isExcessCapture = paymentPaise > ledger.remainingBalancePaise;
      const isReconciliationCapture = isClosedOrder || isExcessCapture;

      const updated = await atomicTransitionPaymentStatus(tx, {
        id: lockedPayment.id,
        allowedStatuses: [PaymentStatus.INITIATED, PaymentStatus.PENDING, PaymentStatus.FAILED],
        data: {
          status: PaymentStatus.SUCCEEDED,
          providerPaymentRef: input.razorpayPaymentId,
          verifiedAt: now,
          failureReason: null,
          reservedUntil: null,
          isReconciliationExcess: isReconciliationCapture,
        },
      });

      if (!updated) {
        const latest =
          typeof tx.payment?.findUnique === 'function'
            ? await tx.payment.findUnique({ where: { id: lockedPayment.id } })
            : null;
        if (latest?.status === PaymentStatus.REFUNDED) {
          throw new ConflictError('This payment has already been refunded');
        }
        if (latest?.status === PaymentStatus.SUCCEEDED) {
          return {
            lockedOrder,
            updated: latest,
            promotedToKds: false,
            idempotentReplay: true,
            paymentSummary: summarizeOrderPayments(currentOrderPayments, effectiveGrandTotal),
          };
        }
        throw new ConflictError('Payment status changed concurrently; please refresh');
      }

      let promotedToKds = false;

      if (isReconciliationCapture) {
        if (typeof tx.auditLog?.create === 'function') {
          await recordAuditLog(tx, {
            restaurantId: lockedOrder.restaurantId,
            action: isClosedOrder
              ? 'PAYMENT_LATE_CAPTURE_REQUIRES_RECONCILIATION'
              : 'PAYMENT_EXCESS_CAPTURE_REQUIRES_RECONCILIATION',
            entityType: 'Payment',
            entityId: updated.id,
            metadata: {
              orderId: lockedOrder.id,
              orderNumber: lockedOrder.orderNumber,
              orderStatus: lockedOrder.status,
              channel: 'VERIFY_GATEWAY',
              providerOrderRef: lockedPayment.providerOrderRef,
              providerPaymentRef: input.razorpayPaymentId,
              amount: new Decimal(updated.amount).toFixed(2),
              collectedBeforeCapture: paiseToDecimalString(ledger.collectedPaise),
              remainingBalanceBeforeCapture: paiseToDecimalString(ledger.remainingBalancePaise),
              orderGrandTotal: new Decimal(effectiveGrandTotal).toFixed(2),
            },
          });
        }
      } else {
        const collectedAfterPaise = ledger.collectedPaise + paymentPaise;
        if (collectedAfterPaise >= ledger.grandTotalPaise) {
          promotedToKds = await this.promoteOrderToKdsIfAwaitingPayment(
            tx,
            lockedOrder,
            'Online payment cryptographically verified; order sent to KDS'
          );
        }
      }

      if (
        (lockedPayment as any).paymentConfigId &&
        typeof tx.restaurantPaymentConfig?.update === 'function'
      ) {
        await tx.restaurantPaymentConfig.update({
          where: { id: (lockedPayment as any).paymentConfigId },
          data: { lastPaymentSuccessAt: now },
        });
      }

      const postPayments = currentOrderPayments.some((p: any) => p.id === updated.id)
        ? currentOrderPayments.map((p: any) => (p.id === updated.id ? updated : p))
        : [...currentOrderPayments, updated];

      return {
        lockedOrder,
        updated,
        promotedToKds,
        idempotentReplay: false,
        paymentSummary: summarizeOrderPayments(postPayments, effectiveGrandTotal),
      };
    };

    let verifyResult: {
      lockedOrder: any;
      updated: any;
      promotedToKds: boolean;
      idempotentReplay: boolean;
      paymentSummary: ReturnType<typeof summarizeOrderPayments>;
    };
    try {
      verifyResult =
        typeof prisma.$transaction === 'function'
          ? await prisma.$transaction(runVerifyDb)
          : await runVerifyDb(prisma);
    } catch (err) {
      if (isUniqueConstraintError(err) || isOrderPaymentInvariantError(err)) {
        throw new ConflictError('Payment state changed concurrently or exceeded balance');
      }
      throw err;
    }

    const { lockedOrder, updated, promotedToKds, idempotentReplay, paymentSummary } = verifyResult;

    if (idempotentReplay) {
      return {
        verified: true,
        idempotentReplay: true,
        payment: {
          id: updated.id,
          status: updated.status,
          method: updated.method,
          amount: new Decimal(updated.amount).toFixed(2),
          isReconciliationExcess: Boolean(updated.isReconciliationExcess),
          verifiedAt: updated.verifiedAt,
        },
        orderPaymentSummary: paymentSummary,
      };
    }

    if (promotedToKds) {
      realtimeEmitter.emitOrderCreated({
        id: lockedOrder.id,
        orderNumber: lockedOrder.orderNumber,
        restaurantId: lockedOrder.restaurantId,
        branchId: lockedOrder.branchId,
        diningTableId: lockedOrder.diningTableId,
        guestSessionId: lockedOrder.guestSessionId,
        status: OrderStatus.PENDING,
        estimatedPrepMinutes: lockedOrder.estimatedPrepMinutes,
        grandTotal: lockedOrder.grandTotal
          ? new Decimal(lockedOrder.grandTotal).toFixed(2)
          : undefined,
      });
    }

    realtimeEmitter.emitPaymentUpdated(
      {
        id: lockedOrder.id,
        orderNumber: lockedOrder.orderNumber,
        restaurantId: lockedOrder.restaurantId,
        branchId: lockedOrder.branchId,
        diningTableId: lockedOrder.diningTableId,
        guestSessionId: lockedOrder.guestSessionId,
        status: promotedToKds ? OrderStatus.PENDING : lockedOrder.status,
        estimatedPrepMinutes: lockedOrder.estimatedPrepMinutes,
      },
      {
        id: updated.id,
        method: updated.method,
        status: updated.status,
        amount: new Decimal(updated.amount).toFixed(2),
        verifiedAt: updated.verifiedAt,
        isReconciliationExcess: Boolean(updated.isReconciliationExcess),
        refundedAmount: new Decimal((updated as any).refundedAmount ?? 0).toFixed(2),
      },
      paymentSummary
    );

    return {
      verified: true,
      idempotentReplay: false,
      payment: {
        id: updated.id,
        status: updated.status,
        method: updated.method,
        amount: new Decimal(updated.amount).toFixed(2),
        isReconciliationExcess: Boolean(updated.isReconciliationExcess),
        verifiedAt: updated.verifiedAt,
      },
      orderPaymentSummary: paymentSummary,
    };
  }

  async processWebhook(rawBody: Buffer, signatureHeader: string, eventIdHeader?: string) {
    if (!this.gateway.verifyWebhookSignature(rawBody, signatureHeader)) {
      logger.warn('Rejected Razorpay webhook due to invalid signature');
      throw new BadRequestError('Invalid webhook signature');
    }

    let parsed: RazorpayWebhookPayload;
    try {
      parsed = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookPayload;
    } catch {
      throw new BadRequestError('Malformed JSON webhook payload');
    }

    const eventType = parsed.event || 'unknown';
    const paymentEntity = parsed.payload?.payment?.entity;
    const refundEntity = parsed.payload?.refund?.entity;
    const transferEntity = parsed.payload?.transfer?.entity;
    const settlementEntity = parsed.payload?.settlement?.entity;
    const productEntity = parsed.payload?.product?.entity;
    const accountEntity = parsed.payload?.account?.entity;

    const providerOrderId = paymentEntity?.order_id;
    const providerPaymentId = paymentEntity?.id ?? refundEntity?.payment_id;
    const providerTransferId = transferEntity?.id;
    const linkedAccountId =
      parsed.account_id ||
      productEntity?.account_id ||
      accountEntity?.id ||
      transferEntity?.recipient;

    const providerEventId =
      eventIdHeader?.trim() ||
      `evt_${crypto
        .createHash('sha256')
        .update(
          `${eventType}:${providerOrderId ?? ''}:${providerPaymentId ?? ''}:${providerTransferId ?? ''}:${linkedAccountId ?? ''}:${settlementEntity?.id ?? ''}:${paymentEntity?.status ?? ''}:${refundEntity?.id ?? ''}:${refundEntity?.amount ?? ''}:${refundEntity?.status ?? ''}`
        )
        .digest('hex')}`;

    const result = await prisma.$transaction(async (tx: any) => {
      const existingEvent = await tx.paymentWebhookEvent.findUnique({
        where: { providerEventId },
      });

      if (existingEvent?.processedAt) {
        return {
          duplicate: true,
          eventType,
          providerEventId,
          updatedOrder: null as any,
          updatedPayment: null as any,
          promotedToKds: false,
          onboardingRestaurantId: null as string | null,
          paymentSummary: undefined as ReturnType<typeof summarizeOrderPayments> | undefined,
        };
      }

      const payment = providerOrderId
        ? await tx.payment.findFirst({
            where: { providerOrderRef: providerOrderId },
            include: { order: true },
          })
        : providerTransferId
        ? await tx.payment.findFirst({
            where: { providerTransferRef: providerTransferId },
            include: { order: true },
          })
        : providerPaymentId
        ? await tx.payment.findFirst({
            where: { providerPaymentRef: providerPaymentId },
            include: { order: true },
          })
        : transferEntity?.source
        ? await tx.payment.findFirst({
            where: {
              OR: [
                { providerPaymentRef: transferEntity.source },
                { providerOrderRef: transferEntity.source },
              ],
            },
            include: { order: true },
          })
        : null;

      const sanitizedReference: Prisma.InputJsonValue = {
        eventType,
        providerOrderId: providerOrderId ?? null,
        providerPaymentId: providerPaymentId ?? null,
        providerTransferId: providerTransferId ?? null,
        providerRefundId: refundEntity?.id ?? null,
        linkedAccountId: linkedAccountId ?? null,
        amountPaise: paymentEntity?.amount ?? refundEntity?.amount ?? transferEntity?.amount ?? null,
        status:
          paymentEntity?.status ??
          refundEntity?.status ??
          transferEntity?.status ??
          productEntity?.activation_status ??
          accountEntity?.status ??
          null,
      };

      const webhookRecord = existingEvent
        ? existingEvent
        : await tx.paymentWebhookEvent.create({
            data: {
              paymentId: payment?.id ?? null,
              providerEventId,
              eventType,
              signatureVerified: true,
              payloadReference: sanitizedReference,
            },
          });

      let updatedPayment: any = null;
      let lockedOrder: any = payment?.order ?? null;
      let promotedToKds = false;
      let onboardingRestaurantId: string | null = null;
      let paymentSummary: ReturnType<typeof summarizeOrderPayments> | undefined;
      const now = new Date();

      if (payment) {
        if (eventType === 'payment.captured' || eventType === 'order.paid') {
          await lockOrderRow(tx, payment.orderId);

          const queriedOrder =
            typeof tx.customerOrder?.findUnique === 'function'
              ? await tx.customerOrder.findUnique({ where: { id: payment.orderId } })
              : undefined;
          lockedOrder = queriedOrder ?? payment.order ?? null;

          const queriedOrderPayments =
            typeof tx.payment?.findMany === 'function'
              ? await tx.payment.findMany({ where: { orderId: payment.orderId } })
              : undefined;
          const orderPayments = Array.isArray(queriedOrderPayments)
            ? queriedOrderPayments
            : [payment];

          const lockedPayment =
            orderPayments.find((p: any) => p.id === payment.id) ?? payment;
          const expectedPaise = toPaise(lockedPayment.amount);
          const capturedPaise = paymentEntity?.amount ?? 0;
          const expectedCurrency = (lockedPayment.currency || 'INR').toUpperCase();
          const capturedCurrency = (paymentEntity?.currency ?? '').toUpperCase();
          const currencyMatches =
            expectedCurrency === 'INR' && capturedCurrency === expectedCurrency;
          const effectiveGrandTotal =
            lockedOrder?.grandTotal !== undefined && lockedOrder?.grandTotal !== null
              ? lockedOrder.grandTotal
              : lockedPayment.amount;

          if (!currencyMatches) {
            logger.warn(
              {
                paymentId: lockedPayment.id,
                expectedCurrency,
                capturedCurrency: capturedCurrency || 'MISSING',
                eventType,
              },
              'Rejected webhook capture due to currency mismatch or missing currency'
            );
            if (lockedOrder && typeof tx.auditLog?.create === 'function') {
              await recordAuditLog(tx, {
                restaurantId: lockedOrder.restaurantId,
                action: 'PAYMENT_CAPTURE_CURRENCY_MISMATCH_REQUIRES_RECONCILIATION',
                entityType: 'Payment',
                entityId: lockedPayment.id,
                metadata: {
                  orderId: lockedOrder.id,
                  orderNumber: lockedOrder.orderNumber,
                  expectedCurrency,
                  capturedCurrency: capturedCurrency || 'MISSING',
                  expectedAmount: new Decimal(lockedPayment.amount).toFixed(2),
                  capturedAmount: paiseToDecimalString(Math.max(0, capturedPaise)),
                  providerOrderRef: lockedPayment.providerOrderRef,
                  providerPaymentRef: providerPaymentId ?? lockedPayment.providerPaymentRef,
                },
              });
            }
          } else if (
            capturedPaise > 0 &&
            capturedPaise < expectedPaise &&
            lockedPayment.status !== PaymentStatus.SUCCEEDED &&
            lockedPayment.status !== PaymentStatus.REFUNDED
          ) {
            // Preserve partial capture evidence for reconciliation; never settle full expected amount or promote KDS
            const partialReason = `Gateway underpayment: captured ₹${paiseToDecimalString(
              capturedPaise
            )} of expected ₹${new Decimal(lockedPayment.amount).toFixed(2)}`;
            updatedPayment = await atomicTransitionPaymentStatus(tx, {
              id: lockedPayment.id,
              allowedStatuses: [
                PaymentStatus.INITIATED,
                PaymentStatus.PENDING,
                PaymentStatus.FAILED,
              ],
              data: {
                status: PaymentStatus.SUCCEEDED,
                amount: paiseToDecimalString(capturedPaise),
                providerPaymentRef: providerPaymentId ?? lockedPayment.providerPaymentRef,
                verifiedAt: now,
                reservedUntil: null,
                isReconciliationExcess: true,
                failureReason: partialReason,
              },
            });
            if (lockedOrder && typeof tx.auditLog?.create === 'function') {
              await recordAuditLog(tx, {
                restaurantId: lockedOrder.restaurantId,
                action: 'PAYMENT_UNDERPAYMENT_REQUIRES_RECONCILIATION',
                entityType: 'Payment',
                entityId: lockedPayment.id,
                metadata: {
                  orderId: lockedOrder.id,
                  orderNumber: lockedOrder.orderNumber,
                  orderStatus: lockedOrder.status,
                  expectedAmount: new Decimal(lockedPayment.amount).toFixed(2),
                  capturedAmount: paiseToDecimalString(capturedPaise),
                  currency: capturedCurrency,
                  providerOrderRef: lockedPayment.providerOrderRef,
                  providerPaymentRef: providerPaymentId ?? lockedPayment.providerPaymentRef,
                },
              });
            }
          } else if (
            capturedPaise >= expectedPaise &&
            lockedPayment.status !== PaymentStatus.SUCCEEDED &&
            lockedPayment.status !== PaymentStatus.REFUNDED
          ) {
            const ledger = computeOrderPaymentLedger(
              orderPayments,
              effectiveGrandTotal,
              now,
              lockedPayment.id
            );
            const isClosedOrder = lockedOrder
              ? TERMINAL_OR_CANCELED_ORDER_STATUSES.has(lockedOrder.status)
              : false;
            const isExcessCapture = expectedPaise > ledger.remainingBalancePaise;
            const isReconciliationCapture = isClosedOrder || isExcessCapture;

            updatedPayment = await atomicTransitionPaymentStatus(tx, {
              id: lockedPayment.id,
              allowedStatuses: [PaymentStatus.INITIATED, PaymentStatus.PENDING, PaymentStatus.FAILED],
              data: {
                status: PaymentStatus.SUCCEEDED,
                providerPaymentRef: providerPaymentId ?? lockedPayment.providerPaymentRef,
                verifiedAt: now,
                failureReason: null,
                reservedUntil: null,
                isReconciliationExcess: isReconciliationCapture,
              },
            });

            if (updatedPayment && lockedOrder) {
              if (isReconciliationCapture) {
                if (typeof tx.auditLog?.create === 'function') {
                  await recordAuditLog(tx, {
                    restaurantId: lockedOrder.restaurantId,
                    action: isClosedOrder
                      ? 'PAYMENT_LATE_CAPTURE_REQUIRES_RECONCILIATION'
                      : 'PAYMENT_EXCESS_CAPTURE_REQUIRES_RECONCILIATION',
                    entityType: 'Payment',
                    entityId: updatedPayment.id,
                    metadata: {
                      orderId: lockedOrder.id,
                      orderNumber: lockedOrder.orderNumber,
                      orderStatus: lockedOrder.status,
                      channel: 'WEBHOOK',
                      eventType,
                      providerOrderRef: lockedPayment.providerOrderRef,
                      providerPaymentRef: providerPaymentId ?? lockedPayment.providerPaymentRef,
                      amount: new Decimal(updatedPayment.amount).toFixed(2),
                      collectedBeforeCapture: paiseToDecimalString(ledger.collectedPaise),
                      remainingBalanceBeforeCapture: paiseToDecimalString(
                        ledger.remainingBalancePaise
                      ),
                      orderGrandTotal: new Decimal(effectiveGrandTotal).toFixed(2),
                    },
                  });
                }
              } else if (ledger.collectedPaise + expectedPaise >= ledger.grandTotalPaise) {
                promotedToKds = await this.promoteOrderToKdsIfAwaitingPayment(
                  tx,
                  lockedOrder,
                  `Payment captured via webhook (${eventType}); order sent to KDS`
                );
              }
            }

            if (
              updatedPayment &&
              lockedPayment.paymentConfigId &&
              typeof tx.restaurantPaymentConfig?.update === 'function'
            ) {
              await tx.restaurantPaymentConfig.update({
                where: { id: lockedPayment.paymentConfigId },
                data: { lastPaymentSuccessAt: now },
              });
            }
          }

          if (updatedPayment) {
            const postPayments = orderPayments.some((p: any) => p.id === updatedPayment.id)
              ? orderPayments.map((p: any) => (p.id === updatedPayment.id ? updatedPayment : p))
              : [...orderPayments, updatedPayment];
            paymentSummary = summarizeOrderPayments(postPayments, effectiveGrandTotal);
          }
        } else if (eventType === 'payment.failed') {
          if (
            payment.status === PaymentStatus.INITIATED ||
            payment.status === PaymentStatus.PENDING
          ) {
            updatedPayment = await atomicTransitionPaymentStatus(tx, {
              id: payment.id,
              allowedStatuses: [PaymentStatus.INITIATED, PaymentStatus.PENDING],
              data: {
                status: PaymentStatus.FAILED,
                providerPaymentRef: providerPaymentId ?? payment.providerPaymentRef,
                reservedUntil: null,
                failureReason: paymentEntity?.error_description ?? 'Payment failed at gateway',
              },
            });
          }
        } else if (eventType === 'transfer.processed') {
          if (
            !payment.linkedAccountId ||
            !transferEntity?.recipient ||
            payment.linkedAccountId === transferEntity.recipient
          ) {
            updatedPayment = await tx.payment.update({
              where: { id: payment.id },
              data: {
                providerTransferRef: providerTransferId ?? payment.providerTransferRef,
                transferStatus: RouteTransferStatus.PROCESSED,
                settlementStatus:
                  transferEntity?.settlement_status === 'on_hold'
                    ? RouteSettlementStatus.ON_HOLD
                    : transferEntity?.settlement_status === 'settled'
                    ? RouteSettlementStatus.SETTLED
                    : RouteSettlementStatus.PENDING,
                providerSettlementId:
                  transferEntity?.recipient_settlement_id ?? payment.providerSettlementId,
              },
            });
          }
        } else if (eventType === 'transfer.failed') {
          updatedPayment = await tx.payment.update({
            where: { id: payment.id },
            data: {
              providerTransferRef: providerTransferId ?? payment.providerTransferRef,
              transferStatus: RouteTransferStatus.FAILED,
              transferFailureReason:
                transferEntity?.error?.description ??
                transferEntity?.error?.reason ??
                'Route transfer failed',
            },
          });
        } else if (eventType === 'refund.processed' || eventType === 'payment.refunded') {
          await lockOrderRow(tx, payment.orderId);

          const queriedOrder =
            typeof tx.customerOrder?.findUnique === 'function'
              ? await tx.customerOrder.findUnique({ where: { id: payment.orderId } })
              : undefined;
          lockedOrder = queriedOrder ?? payment.order ?? null;

          const queriedOrderPayments =
            typeof tx.payment?.findMany === 'function'
              ? await tx.payment.findMany({ where: { orderId: payment.orderId } })
              : undefined;
          const orderPayments = Array.isArray(queriedOrderPayments)
            ? queriedOrderPayments
            : [payment];
          const lockedPayment = orderPayments.find((p: any) => p.id === payment.id) ?? payment;

          if (
            lockedPayment.status === PaymentStatus.SUCCEEDED ||
            lockedPayment.status === PaymentStatus.REFUNDED
          ) {
            const paymentPaise = toPaise(lockedPayment.amount);
            const rawExistingRefundedPaise = toPaise((lockedPayment as any).refundedAmount ?? 0);
            const alreadyRefundedPaise =
              lockedPayment.status === PaymentStatus.REFUNDED && rawExistingRefundedPaise === 0
                ? paymentPaise
                : Math.min(paymentPaise, Math.max(0, rawExistingRefundedPaise));
            const remainingRefundablePaise = Math.max(0, paymentPaise - alreadyRefundedPaise);

            const expectedCurrency = (lockedPayment.currency || 'INR').toUpperCase();
            const refundCurrency = (
              refundEntity?.currency ??
              lockedPayment.currency ??
              'INR'
            ).toUpperCase();
            const requestedRefundPaise =
              refundEntity?.amount !== undefined && refundEntity?.amount !== null
                ? Number(refundEntity.amount)
                : remainingRefundablePaise;

            const refundRef =
              refundEntity?.id?.trim() ||
              (eventIdHeader?.trim() ? `evt_${eventIdHeader.trim()}` : null) ||
              `ref_${crypto
                .createHash('sha256')
                .update(`${providerEventId}:${lockedPayment.id}:${requestedRefundPaise}`)
                .digest('hex')}`;

            const existingRefund =
              typeof (tx as any).paymentRefund?.findUnique === 'function'
                ? await (tx as any).paymentRefund.findUnique({
                    where: { providerRefundRef: refundRef },
                  })
                : null;

            if (
              !existingRefund &&
              refundCurrency === expectedCurrency &&
              requestedRefundPaise > 0 &&
              remainingRefundablePaise > 0
            ) {
              const appliedRefundPaise = Math.min(remainingRefundablePaise, requestedRefundPaise);
              if (typeof (tx as any).paymentRefund?.create === 'function') {
                await (tx as any).paymentRefund.create({
                  data: {
                    paymentId: lockedPayment.id,
                    providerRefundRef: refundRef,
                    amount: paiseToDecimalString(appliedRefundPaise),
                    currency: refundCurrency,
                    status: 'PROCESSED',
                    processedAt: now,
                  },
                });
              }

              const nextRefundedPaise = alreadyRefundedPaise + appliedRefundPaise;
              const isFullPaymentRefund = nextRefundedPaise >= paymentPaise;
              updatedPayment = await atomicTransitionPaymentStatus(tx, {
                id: lockedPayment.id,
                allowedStatuses: [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED],
                data: {
                  status: isFullPaymentRefund ? PaymentStatus.REFUNDED : PaymentStatus.SUCCEEDED,
                  refundedAmount: paiseToDecimalString(nextRefundedPaise),
                  refundedAt: now,
                },
              });

              if (updatedPayment && lockedOrder && typeof tx.auditLog?.create === 'function') {
                await recordAuditLog(tx, {
                  restaurantId: lockedOrder.restaurantId,
                  action: isFullPaymentRefund
                    ? 'PAYMENT_REFUNDED'
                    : 'PAYMENT_PARTIALLY_REFUNDED',
                  entityType: 'Payment',
                  entityId: updatedPayment.id,
                  metadata: {
                    orderId: lockedOrder.id,
                    orderNumber: lockedOrder.orderNumber,
                    paymentId: lockedPayment.id,
                    providerRefundRef: refundRef,
                    refundAmount: paiseToDecimalString(appliedRefundPaise),
                    totalRefundedAmount: paiseToDecimalString(nextRefundedPaise),
                    paymentAmount: new Decimal(lockedPayment.amount).toFixed(2),
                    isPartialRefund: !isFullPaymentRefund,
                    ...(requestedRefundPaise > remainingRefundablePaise
                      ? {
                          excessRefundRequestedAmount: paiseToDecimalString(
                            requestedRefundPaise - remainingRefundablePaise
                          ),
                        }
                      : {}),
                  },
                });
              }

              if (updatedPayment) {
                const postPayments = orderPayments.some((p: any) => p.id === updatedPayment.id)
                  ? orderPayments.map((p: any) =>
                      p.id === updatedPayment.id ? updatedPayment : p
                    )
                  : [...orderPayments, updatedPayment];
                const effectiveGrandTotal =
                  lockedOrder?.grandTotal !== undefined && lockedOrder?.grandTotal !== null
                    ? lockedOrder.grandTotal
                    : lockedPayment.amount;
                paymentSummary = summarizeOrderPayments(postPayments, effectiveGrandTotal);
              }
            }
          }
        }
      }

      if (
        eventType === 'settlement.processed' &&
        settlementEntity?.id &&
        linkedAccountId &&
        typeof tx.payment?.updateMany === 'function'
      ) {
        await tx.payment.updateMany({
          where: {
            linkedAccountId,
            providerSettlementId: settlementEntity.id,
          },
          data: {
            settlementStatus: RouteSettlementStatus.SETTLED,
            settledAt: now,
          },
        });
      }

      // Sync Route Onboarding lifecycle webhooks
      if (
        (eventType.startsWith('product.route.') || eventType.startsWith('account.')) &&
        linkedAccountId &&
        typeof tx.restaurantPaymentConfig?.findUnique === 'function'
      ) {
        const cfg = await tx.restaurantPaymentConfig.findUnique({
          where: { linkedAccountId },
        });
        if (cfg) {
          const nextStatus = mapRazorpayActivationStatus(
            productEntity?.activation_status,
            accountEntity?.status
          );
          await tx.restaurantPaymentConfig.update({
            where: { id: cfg.id },
            data: {
              onboardingStatus: nextStatus,
              lastVerifiedAt: now,
              ...(productEntity?.requirements
                ? { pendingRequirements: productEntity.requirements as Prisma.InputJsonValue }
                : {}),
              ...(nextStatus !== MerchantOnboardingStatus.ACTIVE
                ? { onlinePaymentEnabled: false }
                : {}),
            },
          });
          if (typeof tx.paymentAuditLog?.create === 'function') {
            await tx.paymentAuditLog.create({
              data: {
                restaurantId: cfg.restaurantId,
                action: `WEBHOOK_${eventType.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}`,
                previousValue: { onboardingStatus: cfg.onboardingStatus },
                newValue: { onboardingStatus: nextStatus, linkedAccountId },
              },
            });
          }
          onboardingRestaurantId = cfg.restaurantId;
        }
      }

      await tx.paymentWebhookEvent.update({
        where: { id: webhookRecord.id },
        data: { processedAt: now },
      });

      return {
        duplicate: false,
        eventType,
        providerEventId,
        updatedOrder: lockedOrder ?? payment?.order ?? null,
        updatedPayment,
        promotedToKds,
        onboardingRestaurantId,
        paymentSummary,
      };
    });

    if (result.onboardingRestaurantId) {
      invalidateGuestMenuCache(result.onboardingRestaurantId);
      realtimeEmitter.emitRestaurantUpdated(result.onboardingRestaurantId, {
        action: 'PAYMENT_ONBOARDING_WEBHOOK',
        eventType: result.eventType,
      });
    }

    if (result.updatedOrder && result.promotedToKds) {
      realtimeEmitter.emitOrderCreated({
        id: result.updatedOrder.id,
        orderNumber: result.updatedOrder.orderNumber,
        restaurantId: result.updatedOrder.restaurantId,
        branchId: result.updatedOrder.branchId,
        diningTableId: result.updatedOrder.diningTableId,
        guestSessionId: result.updatedOrder.guestSessionId,
        status: OrderStatus.PENDING,
        estimatedPrepMinutes: result.updatedOrder.estimatedPrepMinutes,
        grandTotal: result.updatedOrder.grandTotal
          ? new Decimal(result.updatedOrder.grandTotal).toFixed(2)
          : undefined,
      });
    }

    if (result.updatedOrder && result.updatedPayment) {
      realtimeEmitter.emitPaymentUpdated(
        {
          id: result.updatedOrder.id,
          orderNumber: result.updatedOrder.orderNumber,
          restaurantId: result.updatedOrder.restaurantId,
          branchId: result.updatedOrder.branchId,
          diningTableId: result.updatedOrder.diningTableId,
          guestSessionId: result.updatedOrder.guestSessionId,
          status: result.promotedToKds ? OrderStatus.PENDING : result.updatedOrder.status,
          estimatedPrepMinutes: result.updatedOrder.estimatedPrepMinutes,
        },
        {
          id: result.updatedPayment.id,
          method: result.updatedPayment.method,
          status: result.updatedPayment.status,
          amount: new Decimal(result.updatedPayment.amount).toFixed(2),
          verifiedAt: result.updatedPayment.verifiedAt,
          isReconciliationExcess: Boolean(result.updatedPayment.isReconciliationExcess),
          refundedAmount: new Decimal((result.updatedPayment as any).refundedAmount ?? 0).toFixed(2),
        },
        result.paymentSummary
      );
    }

    return {
      duplicate: result.duplicate,
      eventType: result.eventType,
      providerEventId: result.providerEventId,
      paymentStatus: result.updatedPayment?.status ?? null,
      promotedToKds: result.promotedToKds,
    };
  }

  private buildIdempotencyRequestHash(payload: unknown): string {
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private async lockIdempotencySlotTx(
    tx: any,
    restaurantId: string,
    operation: string,
    idempotencyKey: string
  ): Promise<void> {
    if (typeof tx.$executeRaw === 'function') {
      const slot = `${restaurantId}:${operation}:${idempotencyKey}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${slot}))`;
    }
  }

  async settleOfflinePayment(
    restaurantId: string,
    orderId: string,
    input: SettleOfflinePaymentInput,
    actorUserId: string
  ) {
    const now = new Date();
    const requestedPaise = input.amount !== undefined ? toPaise(input.amount) : undefined;
    if (requestedPaise !== undefined && requestedPaise <= 0) {
      throw new BadRequestError('Settlement amount must be positive');
    }

    const trimmedKey = input.idempotencyKey?.trim();
    const normalizedPayload = {
      restaurantId,
      orderId,
      channel: input.channel,
      amountPaise: requestedPaise ?? null,
      reference: input.reference?.trim() || null,
    };
    const requestHash = this.buildIdempotencyRequestHash(normalizedPayload);

    let txResult: {
      response?: any;
      order?: any;
      payment?: any;
      paidAmount?: string;
      remainingBalance?: string;
      paymentStatus?: string;
      paymentSummary?: ReturnType<typeof summarizeOrderPayments>;
      idempotentReplay: boolean;
    };
    try {
      txResult = await prisma.$transaction(async (tx) => {
        const hasIdemStore = typeof (tx as any).paymentIdempotencyRecord?.findUnique === 'function';
        if (trimmedKey) {
          await this.lockIdempotencySlotTx(tx, restaurantId, 'SETTLE_OFFLINE', trimmedKey);
          if (hasIdemStore) {
            const existingRecord = await (tx as any).paymentIdempotencyRecord.findUnique({
              where: {
                restaurantId_operation_idempotencyKey: {
                  restaurantId,
                  operation: 'SETTLE_OFFLINE',
                  idempotencyKey: trimmedKey,
                },
              },
            });
            if (existingRecord) {
              if (existingRecord.requestHash !== requestHash) {
                throw new ConflictError(
                  'Idempotency key has already been used with a different payment request payload'
                );
              }
              return {
                response: {
                  ...(existingRecord.responsePayload as Record<string, unknown>),
                  idempotentReplay: true,
                },
                idempotentReplay: true,
              };
            }
          }
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id
            FROM customer_orders
            WHERE id = ${orderId} AND restaurant_id = ${restaurantId}
            FOR UPDATE
          `;
        }

        const order = await tx.customerOrder.findFirst({
          where: { id: orderId, restaurantId },
          include: { payments: { orderBy: { createdAt: 'desc' } } },
        });

        if (!order) {
          throw new NotFoundError('Order not found for this restaurant');
        }

        if (
          order.status === OrderStatus.REJECTED ||
          order.status === OrderStatus.CANCELLED ||
          order.status === OrderStatus.AWAITING_PAYMENT
        ) {
          throw new BadRequestError(
            `Cannot settle offline payment for an order in ${order.status.toLowerCase()} state`
          );
        }

        if (trimmedKey && !hasIdemStore) {
          const existingIdem = order.payments.find((p: any) => p.idempotencyKey === trimmedKey);
          if (existingIdem) {
            const existingAmtPaise = toPaise(existingIdem.amount ?? 0);
            const refMismatch =
              normalizedPayload.reference !== null &&
              existingIdem.providerPaymentRef !== normalizedPayload.reference;
            const channelMismatch = existingIdem.provider !== input.channel;
            const amountMismatch =
              requestedPaise !== undefined && existingAmtPaise !== requestedPaise;
            if (channelMismatch || amountMismatch || refMismatch) {
              throw new ConflictError(
                'Idempotency key has already been used with a different payment request payload'
              );
            }
            const summary = summarizeOrderPayments(order.payments, order.grandTotal);
            return {
              order,
              payment: existingIdem,
              paidAmount: summary.paidAmount,
              remainingBalance: summary.remainingBalance,
              paymentStatus: summary.paymentStatus,
              paymentSummary: summary,
              idempotentReplay: true,
            };
          }
        }

        await expireStaleGatewayReservations(tx, order.id, now, order.payments);

        const ledger = computeOrderPaymentLedger(order.payments, order.grandTotal, now);
        if (ledger.remainingBalancePaise <= 0) {
          throw new ConflictError('Order payment is already settled');
        }

        const settlePaise =
          requestedPaise !== undefined ? requestedPaise : ledger.remainingBalancePaise;
        if (settlePaise <= 0) {
          throw new BadRequestError('Settlement amount must be positive');
        }
        if (ledger.activeReservedPaise > 0 && settlePaise > ledger.remainingReservablePaise) {
          throw new ConflictError(
            'An online payment is currently pending confirmation for this order. Please wait for it to complete or expire before settling at the counter.'
          );
        }
        if (settlePaise > ledger.remainingBalancePaise) {
          throw new ConflictError(
            `Settlement amount (₹${paiseToDecimalString(
              settlePaise
            )}) exceeds remaining order balance (₹${paiseToDecimalString(
              ledger.remainingBalancePaise
            )})`
          );
        }

        const recorded = await this.recordOfflinePaymentAllocationTx(tx, {
          restaurantId,
          order,
          ledgerCollectedPaise: ledger.collectedPaise,
          ledgerGrandTotalPaise: ledger.grandTotalPaise,
          settlePaise,
          channel: input.channel,
          reference: input.reference,
          idempotencyKey: trimmedKey || `offline_${order.id}_${crypto.randomUUID()}`,
          actorUserId,
          now,
        });

        if (recorded.paymentStatus === 'PAID') {
          await this.closeSettledSessionsAndReleaseTablesTx(tx, {
            restaurantId,
            settledOrders: [order],
            actorUserId,
          });
        }

        const serializedResponse = {
          id: recorded.payment.id,
          orderId: order.id,
          method: recorded.payment.method,
          provider: recorded.payment.provider,
          status: recorded.payment.status,
          amount: new Decimal(recorded.payment.amount).toFixed(2),
          paidAmount: recorded.paidAmount,
          remainingBalance: recorded.remainingBalance,
          paymentStatus: recorded.paymentStatus,
          idempotentReplay: false,
          verifiedAt: recorded.payment.verifiedAt,
        };

        if (trimmedKey && hasIdemStore) {
          await (tx as any).paymentIdempotencyRecord.create({
            data: {
              restaurantId,
              operation: 'SETTLE_OFFLINE',
              idempotencyKey: trimmedKey,
              requestHash,
              responsePayload: serializedResponse,
            },
          });
        }

        return {
          ...recorded,
          response: serializedResponse,
          idempotentReplay: false,
        };
      });
    } catch (err) {
      if (isUniqueConstraintError(err) || isOrderPaymentInvariantError(err)) {
        throw new ConflictError('Order payment exceeds remaining balance or was already settled');
      }
      throw err;
    }

    const {
      response: prebuiltResponse,
      order,
      payment: settledPayment,
      paidAmount,
      remainingBalance,
      paymentStatus,
      paymentSummary,
      idempotentReplay,
    } = txResult;

    if (!idempotentReplay && order && settledPayment) {
      realtimeEmitter.emitPaymentUpdated(
        {
          id: order.id,
          orderNumber: order.orderNumber,
          restaurantId: order.restaurantId,
          branchId: order.branchId,
          diningTableId: order.diningTableId,
          guestSessionId: order.guestSessionId,
          status: order.status,
          estimatedPrepMinutes: order.estimatedPrepMinutes,
        },
        {
          id: settledPayment.id,
          method: settledPayment.method,
          status: settledPayment.status,
          amount: new Decimal(settledPayment.amount).toFixed(2),
          verifiedAt: settledPayment.verifiedAt,
          isReconciliationExcess: Boolean(settledPayment.isReconciliationExcess),
          refundedAmount: new Decimal((settledPayment as any).refundedAmount ?? 0).toFixed(2),
        },
        paymentSummary
      );
    }

    return (
      prebuiltResponse ?? {
        id: settledPayment.id,
        orderId: order.id,
        method: settledPayment.method,
        provider: settledPayment.provider,
        status: settledPayment.status,
        amount: new Decimal(settledPayment.amount).toFixed(2),
        paidAmount,
        remainingBalance,
        paymentStatus,
        idempotentReplay,
        verifiedAt: settledPayment.verifiedAt,
      }
    );
  }

  private async recordOfflinePaymentAllocationTx(
    tx: any,
    params: {
      restaurantId: string;
      order: any;
      ledgerCollectedPaise: number;
      ledgerGrandTotalPaise: number;
      settlePaise: number;
      channel: 'CASH' | 'UPI_COUNTER' | 'CARD_POS';
      reference?: string;
      idempotencyKey: string;
      actorUserId: string;
      now: Date;
    }
  ) {
    const {
      restaurantId,
      order,
      ledgerCollectedPaise,
      ledgerGrandTotalPaise,
      settlePaise,
      channel,
      reference,
      idempotencyKey,
      actorUserId,
      now,
    } = params;

    const settleAmountDecimal = paiseToDecimalString(settlePaise);
    const pendingOffline = order.payments.find(
      (p: any) =>
        p.method === PaymentMethod.PAY_AT_RESTAURANT && p.status === PaymentStatus.PENDING
    );

    let payment: any;
    if (pendingOffline) {
      payment = await atomicTransitionPaymentStatus(tx, {
        id: pendingOffline.id,
        allowedStatuses: [PaymentStatus.PENDING],
        data: {
          restaurantId,
          provider: channel,
          status: PaymentStatus.SUCCEEDED,
          amount: settleAmountDecimal,
          providerPaymentRef: reference || 'CASHIER_SETTLED',
          idempotencyKey,
          verifiedAt: now,
          reservedUntil: null,
        },
      });
      if (!payment) {
        throw new ConflictError('Order payment state changed concurrently');
      }
    } else {
      payment = await tx.payment.create({
        data: {
          orderId: order.id,
          restaurantId,
          provider: channel,
          method: PaymentMethod.PAY_AT_RESTAURANT,
          status: PaymentStatus.SUCCEEDED,
          amount: settleAmountDecimal,
          currency: 'INR',
          transferStatus: RouteTransferStatus.NOT_APPLICABLE,
          providerPaymentRef: reference || 'CASHIER_SETTLED',
          idempotencyKey,
          verifiedAt: now,
        },
      });
    }

    const newCollectedPaise = ledgerCollectedPaise + settlePaise;
    const newRemainingPaise = Math.max(0, ledgerGrandTotalPaise - newCollectedPaise);

    await recordAuditLog(tx, {
      actorUserId,
      restaurantId,
      action:
        newRemainingPaise === 0 ? 'OFFLINE_PAYMENT_SETTLED' : 'OFFLINE_PARTIAL_PAYMENT_SETTLED',
      entityType: 'Payment',
      entityId: payment.id,
      metadata: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        channel,
        amount: new Decimal(payment.amount).toFixed(2),
        paidAmount: paiseToDecimalString(newCollectedPaise),
        remainingBalance: paiseToDecimalString(newRemainingPaise),
        paymentStatus: newRemainingPaise === 0 ? 'PAID' : 'PARTIALLY_PAID',
      },
    });

    const postPayments = order.payments.some((p: any) => p.id === payment.id)
      ? order.payments.map((p: any) => (p.id === payment.id ? payment : p))
      : [...order.payments, payment];
    const paymentSummary = summarizeOrderPayments(postPayments, order.grandTotal);

    return {
      order,
      payment,
      paidAmount: paymentSummary.paidAmount,
      remainingBalance: paymentSummary.remainingBalance,
      paymentStatus: paymentSummary.paymentStatus,
      paymentSummary,
    };
  }

  /**
   * Atomically settles one or more orders (with optional pre-settlement percentage discount
   * and optional partial collection allocated deterministically FIFO in integer paise).
   */
  async settleCombinedOfflinePayment(
    restaurantId: string,
    input: SettleCombinedOfflinePaymentInput,
    actorUserId: string
  ) {
    const now = new Date();
    const uniqueOrderIds = Array.from(new Set(input.orderIds));
    if (uniqueOrderIds.length === 0) {
      throw new BadRequestError('At least one orderId is required');
    }

    const discountPercent = Number(input.discountPercent ?? 0);
    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
      throw new BadRequestError('discountPercent must be between 0 and 100');
    }

    const requestedPaise = input.amount !== undefined ? toPaise(input.amount) : undefined;
    if (requestedPaise !== undefined && requestedPaise <= 0) {
      throw new BadRequestError('Settlement amount must be positive');
    }

    const trimmedKey = input.idempotencyKey?.trim();
    const sortedIds = [...uniqueOrderIds].sort();
    const normalizedPayload = {
      restaurantId,
      orderIds: uniqueOrderIds,
      channel: input.channel,
      amountPaise: requestedPaise ?? null,
      discountPercent,
      reference: input.reference?.trim() || null,
    };
    const requestHash = this.buildIdempotencyRequestHash(normalizedPayload);

    let txResult: {
      idempotentReplay: boolean;
      responsePayload: {
        idempotentReplay: boolean;
        totalCollected: string;
        totalRemainingBalance: string;
        paymentStatus: string;
        discountPercent: number;
        orders: Array<{
          orderId: string;
          orderNumber: string;
          subtotal: string;
          discountTotal: string;
          taxTotal: string;
          grandTotal: string;
          paidAmount: string;
          remainingBalance: string;
          paymentStatus: string;
          allocatedAmount: string;
        }>;
        payments: any[];
      };
      emitEvents: Array<{
        order: any;
        payment: any;
        paymentSummary: ReturnType<typeof summarizeOrderPayments>;
      }>;
    };

    try {
      txResult = await prisma.$transaction(async (tx) => {
        const hasIdemStore = typeof (tx as any).paymentIdempotencyRecord?.findUnique === 'function';
        if (trimmedKey) {
          await this.lockIdempotencySlotTx(tx, restaurantId, 'SETTLE_COMBINED_OFFLINE', trimmedKey);
          if (hasIdemStore) {
            const existingRecord = await (tx as any).paymentIdempotencyRecord.findUnique({
              where: {
                restaurantId_operation_idempotencyKey: {
                  restaurantId,
                  operation: 'SETTLE_COMBINED_OFFLINE',
                  idempotencyKey: trimmedKey,
                },
              },
            });
            if (existingRecord) {
              if (existingRecord.requestHash !== requestHash) {
                throw new ConflictError(
                  'Idempotency key has already been used with a different payment request payload'
                );
              }
              return {
                idempotentReplay: true,
                responsePayload: {
                  ...(existingRecord.responsePayload as any),
                  idempotentReplay: true,
                },
                emitEvents: [],
              };
            }
          }
        }

        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id
            FROM customer_orders
            WHERE restaurant_id = ${restaurantId}
              AND id IN (${Prisma.join(sortedIds)})
            ORDER BY id ASC
            FOR UPDATE
          `;
        }

        const fetchedOrders = await tx.customerOrder.findMany({
          where: { restaurantId, id: { in: sortedIds } },
          include: {
            payments: { orderBy: { createdAt: 'desc' } },
            taxLines: { include: { taxRule: { select: { calculationType: true } } } },
          },
        });

        const byId = new Map(fetchedOrders.map((o) => [o.id, o]));
        const orderedList = uniqueOrderIds
          .map((id) => byId.get(id))
          .filter((o): o is NonNullable<typeof o> => Boolean(o));

        if (orderedList.length !== uniqueOrderIds.length) {
          throw new NotFoundError('One or more orders were not found for this restaurant');
        }

        if (new Set(orderedList.map((order) => order.branchId)).size > 1) {
          throw new BadRequestError('Combined settlement requires orders from the same branch');
        }

        for (const order of orderedList) {
          if (
            order.status === OrderStatus.REJECTED ||
            order.status === OrderStatus.CANCELLED ||
            order.status === OrderStatus.AWAITING_PAYMENT
          ) {
            throw new BadRequestError(
              `Cannot settle offline payment for order ${order.orderNumber} in ${order.status.toLowerCase()} state`
            );
          }
        }

        // Apply optional discount consistently across selected orders & their tax lines
        const contexts: Array<{
          order: any;
          ledger: ReturnType<typeof computeOrderPaymentLedger>;
          remainingPaise: number;
        }> = [];

        for (const order of orderedList) {
          const currentLedger = computeOrderPaymentLedger(order.payments, order.grandTotal, now);

          if (discountPercent > 0) {
            if (new Decimal(order.discountTotal ?? 0).greaterThan(0)) {
              throw new ConflictError(
                `A discount has already been applied to order ${order.orderNumber}.`
              );
            }

            const sub = new Decimal(order.subtotal);
            const prevTax = new Decimal(order.taxTotal);
            const orderDiscount = sub
              .times(discountPercent)
              .dividedBy(100)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
            const taxable = Decimal.max(0, sub.minus(orderDiscount));

            const existingTaxLines = Array.isArray((order as any).taxLines)
              ? (order as any).taxLines
              : [];
            const taxLineUpdates: Array<{ id: string; taxableAmount: string; taxAmount: string }> = [];
            let nextTax: Decimal;

            if (existingTaxLines.length > 0) {
              let lineTaxSum = new Decimal(0);
              for (const tl of existingTaxLines) {
                const calcType = tl.taxRule?.calculationType;
                const lineTax =
                  calcType === 'FIXED_PER_ORDER'
                    ? new Decimal(tl.taxAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
                    : taxable
                        .times(new Decimal(tl.rateSnapshot))
                        .dividedBy(100)
                        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
                lineTaxSum = lineTaxSum.plus(lineTax);
                taxLineUpdates.push({
                  id: tl.id,
                  taxableAmount: taxable.toFixed(2),
                  taxAmount: lineTax.toFixed(2),
                });
              }
              nextTax = lineTaxSum.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
            } else {
              const effectiveRate = sub.greaterThan(0) ? prevTax.dividedBy(sub) : new Decimal(0);
              nextTax = taxable.times(effectiveRate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
            }

            const nextGrand = taxable.plus(nextTax).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
            const nextGrandPaise = toPaise(nextGrand);

            if (nextGrandPaise < currentLedger.collectedPaise) {
              throw new ConflictError(
                `Discounted total (₹${nextGrand.toFixed(
                  2
                )}) for order ${order.orderNumber} cannot be less than already collected payments (₹${paiseToDecimalString(
                  currentLedger.collectedPaise
                )}).`
              );
            }

            for (const tlUpdate of taxLineUpdates) {
              if (typeof (tx as any).orderTaxLine?.update === 'function') {
                await (tx as any).orderTaxLine.update({
                  where: { id: tlUpdate.id },
                  data: {
                    taxableAmount: tlUpdate.taxableAmount,
                    taxAmount: tlUpdate.taxAmount,
                  },
                });
              }
            }

            const updatedOrder = await tx.customerOrder.update({
              where: { id: order.id },
              data: {
                discountTotal: orderDiscount.toFixed(2),
                taxTotal: nextTax.toFixed(2),
                grandTotal: nextGrand.toFixed(2),
              },
            });
            order.discountTotal = updatedOrder.discountTotal;
            order.taxTotal = updatedOrder.taxTotal;
            order.grandTotal = updatedOrder.grandTotal;

            await recordAuditLog(tx, {
              actorUserId,
              restaurantId,
              action: 'ORDER_DISCOUNT_APPLIED',
              entityType: 'CustomerOrder',
              entityId: order.id,
              metadata: {
                orderId: order.id,
                orderNumber: order.orderNumber,
                discountPercent,
                discountTotal: orderDiscount.toFixed(2),
                taxTotal: nextTax.toFixed(2),
                grandTotal: nextGrand.toFixed(2),
                updatedTaxLines: taxLineUpdates.length,
              },
            });
          }

          await expireStaleGatewayReservations(tx, order.id, now, order.payments);

          const effectiveLedger = computeOrderPaymentLedger(order.payments, order.grandTotal, now);
          contexts.push({
            order,
            ledger: effectiveLedger,
            remainingPaise: effectiveLedger.remainingBalancePaise,
          });
        }

        const totalRemainingPaise = contexts.reduce((acc, c) => acc + c.remainingPaise, 0);
        if (totalRemainingPaise <= 0) {
          throw new ConflictError('Order payment is already settled');
        }

        const totalReservablePaise = contexts.reduce(
          (acc, c) => acc + c.ledger.remainingReservablePaise,
          0
        );
        const collectPaise = requestedPaise !== undefined ? requestedPaise : totalRemainingPaise;
        if (collectPaise <= 0) {
          throw new BadRequestError('Settlement amount must be positive');
        }
        if (totalReservablePaise < totalRemainingPaise && collectPaise > totalReservablePaise) {
          throw new ConflictError(
            'One or more selected orders have a pending online payment awaiting confirmation.'
          );
        }
        if (collectPaise > totalRemainingPaise) {
          throw new ConflictError(
            `Settlement amount (₹${paiseToDecimalString(
              collectPaise
            )}) exceeds combined remaining balance (₹${paiseToDecimalString(totalRemainingPaise)})`
          );
        }

        // Deterministic FIFO allocation in integer paise so SUM(allocations) === collectPaise
        let unassignedPaise = collectPaise;
        const allocatedByOrderId = new Map<string, number>();
        const recordedPayments: any[] = [];
        const emitEvents: Array<{
          order: any;
          payment: any;
          paymentSummary: ReturnType<typeof summarizeOrderPayments>;
        }> = [];
        const summariesByOrderId = new Map<string, ReturnType<typeof summarizeOrderPayments>>();

        for (const ctx of contexts) {
          if (unassignedPaise <= 0 || ctx.remainingPaise <= 0) {
            summariesByOrderId.set(
              ctx.order.id,
              summarizeOrderPayments(ctx.order.payments, ctx.order.grandTotal)
            );
            continue;
          }

          const allocPaise = Math.min(ctx.remainingPaise, unassignedPaise);
          unassignedPaise -= allocPaise;
          allocatedByOrderId.set(ctx.order.id, allocPaise);

          const recorded = await this.recordOfflinePaymentAllocationTx(tx, {
            restaurantId,
            order: ctx.order,
            ledgerCollectedPaise: ctx.ledger.collectedPaise,
            ledgerGrandTotalPaise: ctx.ledger.grandTotalPaise,
            settlePaise: allocPaise,
            channel: input.channel,
            reference: input.reference,
            idempotencyKey: trimmedKey
              ? `${trimmedKey}:${ctx.order.id}`
              : `offline_comb_${ctx.order.id}_${crypto.randomUUID()}`,
            actorUserId,
            now,
          });

          recordedPayments.push(recorded.payment);
          summariesByOrderId.set(ctx.order.id, recorded.paymentSummary);
          emitEvents.push({
            order: ctx.order,
            payment: recorded.payment,
            paymentSummary: recorded.paymentSummary,
          });
        }

        const orderSummaries = contexts.map((ctx) => {
          const sum = summariesByOrderId.get(ctx.order.id)!;
          return {
            orderId: ctx.order.id,
            orderNumber: ctx.order.orderNumber,
            subtotal: new Decimal(ctx.order.subtotal).toFixed(2),
            discountTotal: new Decimal(ctx.order.discountTotal ?? 0).toFixed(2),
            taxTotal: new Decimal(ctx.order.taxTotal).toFixed(2),
            grandTotal: new Decimal(ctx.order.grandTotal).toFixed(2),
            paidAmount: sum.paidAmount,
            remainingBalance: sum.remainingBalance,
            paymentStatus: sum.paymentStatus,
            allocatedAmount: paiseToDecimalString(allocatedByOrderId.get(ctx.order.id) ?? 0),
          };
        });

        const totalAfterRemainingPaise = orderSummaries.reduce(
          (acc, s) => acc + toPaise(s.remainingBalance),
          0
        );

        const fullyPaidOrders = contexts
          .filter((ctx) => summariesByOrderId.get(ctx.order.id)?.paymentStatus === 'PAID')
          .map((ctx) => ctx.order);
        if (fullyPaidOrders.length > 0) {
          await this.closeSettledSessionsAndReleaseTablesTx(tx, {
            restaurantId,
            settledOrders: fullyPaidOrders,
            actorUserId,
          });
        }

        const responsePayload = {
          idempotentReplay: false,
          totalCollected: paiseToDecimalString(collectPaise),
          totalRemainingBalance: paiseToDecimalString(totalAfterRemainingPaise),
          paymentStatus: totalAfterRemainingPaise === 0 ? 'PAID' : 'PARTIALLY_PAID',
          discountPercent,
          orders: orderSummaries,
          payments: recordedPayments.map((p) => ({
            id: p.id,
            orderId: p.orderId,
            method: p.method,
            provider: p.provider,
            status: p.status,
            amount: new Decimal(p.amount).toFixed(2),
            verifiedAt: p.verifiedAt,
          })),
        };

        if (trimmedKey && hasIdemStore) {
          await (tx as any).paymentIdempotencyRecord.create({
            data: {
              restaurantId,
              operation: 'SETTLE_COMBINED_OFFLINE',
              idempotencyKey: trimmedKey,
              requestHash,
              responsePayload,
            },
          });
        }

        return {
          idempotentReplay: false,
          responsePayload,
          emitEvents,
        };
      });
    } catch (err) {
      if (isUniqueConstraintError(err) || isOrderPaymentInvariantError(err)) {
        throw new ConflictError('Order payment exceeds remaining balance or was already settled');
      }
      throw err;
    }

    for (const evt of txResult.emitEvents) {
      realtimeEmitter.emitPaymentUpdated(
        {
          id: evt.order.id,
          orderNumber: evt.order.orderNumber,
          restaurantId: evt.order.restaurantId,
          branchId: evt.order.branchId,
          diningTableId: evt.order.diningTableId,
          guestSessionId: evt.order.guestSessionId,
          status: evt.order.status,
          estimatedPrepMinutes: evt.order.estimatedPrepMinutes,
        },
        {
          id: evt.payment.id,
          method: evt.payment.method,
          status: evt.payment.status,
          amount: new Decimal(evt.payment.amount).toFixed(2),
          verifiedAt: evt.payment.verifiedAt,
          isReconciliationExcess: Boolean(evt.payment.isReconciliationExcess),
          refundedAmount: new Decimal((evt.payment as any).refundedAmount ?? 0).toFixed(2),
        },
        evt.paymentSummary
      );
    }

    return txResult.responsePayload;
  }

  /**
   * Safely closes settled dining guest sessions and releases tables only when
   * all non-cancelled/non-rejected orders in that session/table are fully paid.
   * Never closes unrelated guest sessions.
   */
  private async closeSettledSessionsAndReleaseTablesTx(
    tx: any,
    params: {
      restaurantId: string;
      settledOrders: Array<{
        id: string;
        guestSessionId?: string | null;
        diningTableId?: string | null;
      }>;
      actorUserId: string;
    }
  ) {
    if (typeof tx.customerOrder?.findMany !== 'function') {
      return;
    }

    const now = new Date();
    const settledOrderIds = new Set(params.settledOrders.map((o) => o.id));
    const sessionIds = Array.from(
      new Set(params.settledOrders.map((o) => o.guestSessionId).filter(Boolean) as string[])
    );
    const tableIds = Array.from(
      new Set(params.settledOrders.map((o) => o.diningTableId).filter(Boolean) as string[])
    );

    const closedSessionIds: string[] = [];
    for (const guestSessionId of sessionIds) {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`
          SELECT id
          FROM guest_sessions
          WHERE id = ${guestSessionId}
          FOR UPDATE
        `;
      }

      const sessionOrders = await tx.customerOrder.findMany({
        where: {
          restaurantId: params.restaurantId,
          guestSessionId,
          status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REJECTED] },
        },
        include: { payments: true },
      });

      const allPaid =
        Array.isArray(sessionOrders) &&
        sessionOrders.length > 0 &&
        sessionOrders.every((ord: any) => {
          if (settledOrderIds.has(ord.id)) return true;
          return (
            computeOrderPaymentLedger(ord.payments, ord.grandTotal, now).remainingBalancePaise === 0
          );
        });

      if (allPaid && typeof tx.guestSession?.updateMany === 'function') {
        const updated = await tx.guestSession.updateMany({
          where: { id: guestSessionId, status: GuestSessionStatus.ACTIVE },
          data: { status: GuestSessionStatus.CLOSED },
        });
        if (updated?.count > 0) {
          closedSessionIds.push(guestSessionId);
        }
      }
    }

    const releasedTableIds: string[] = [];
    for (const diningTableId of tableIds) {
      const tableOrders = await tx.customerOrder.findMany({
        where: {
          restaurantId: params.restaurantId,
          diningTableId,
          status: { notIn: [OrderStatus.CANCELLED, OrderStatus.REJECTED] },
        },
        include: { payments: true },
      });

      const hasUnpaidOrders =
        Array.isArray(tableOrders) &&
        tableOrders.some((ord: any) => {
          if (settledOrderIds.has(ord.id)) return false;
          return (
            computeOrderPaymentLedger(ord.payments, ord.grandTotal, now).remainingBalancePaise > 0
          );
        });

      const remainingActiveSessions =
        typeof tx.guestSession?.count === 'function'
          ? await tx.guestSession.count({
              where: { diningTableId, status: GuestSessionStatus.ACTIVE },
            })
          : 0;

      if (
        !hasUnpaidOrders &&
        remainingActiveSessions === 0 &&
        typeof tx.diningTable?.updateMany === 'function'
      ) {
        const released = await tx.diningTable.updateMany({
          where: {
            id: diningTableId,
            occupancyStatus: { not: TableOccupancyStatus.AVAILABLE },
          },
          data: { occupancyStatus: TableOccupancyStatus.AVAILABLE },
        });
        if (released?.count > 0) {
          releasedTableIds.push(diningTableId);
        }
      }
    }

    if (closedSessionIds.length > 0 || releasedTableIds.length > 0) {
      await recordAuditLog(tx, {
        actorUserId: params.actorUserId,
        restaurantId: params.restaurantId,
        action: 'TABLE_SESSION_CLOSED',
        entityType: 'DiningTable',
        entityId: releasedTableIds[0] ?? tableIds[0] ?? closedSessionIds[0],
        metadata: {
          closedSessionIds,
          releasedTableIds,
          settledOrderIds: Array.from(settledOrderIds),
        },
      });
    }
  }

  async getVerifiedRevenueSummary(restaurantId: string, branchId?: string) {
    const orderFilter: Prisma.CustomerOrderWhereInput = {
      restaurantId,
      ...(branchId ? { branchId } : {}),
    };

    const [verifiedByMethod, statusCounts, excessAggregate] = await Promise.all([
      prisma.payment.groupBy({
        by: ['method'],
        where: {
          order: orderFilter,
          status: PaymentStatus.SUCCEEDED,
          isReconciliationExcess: false,
        },
        _sum: { amount: true, refundedAmount: true },
        _count: { id: true },
      }),
      prisma.payment.groupBy({
        by: ['status'],
        where: { order: orderFilter },
        _sum: { amount: true, refundedAmount: true },
        _count: { id: true },
      }),
      typeof (prisma.payment as any).aggregate === 'function'
        ? (prisma.payment as any).aggregate({
            where: {
              order: orderFilter,
              status: PaymentStatus.SUCCEEDED,
              isReconciliationExcess: true,
            },
            _sum: { amount: true, refundedAmount: true },
            _count: { id: true },
          })
        : Promise.resolve({ _sum: { amount: 0, refundedAmount: 0 }, _count: { id: 0 } }),
    ]);

    const netRowAmount = (row: { _sum?: { amount?: unknown; refundedAmount?: unknown } }) => {
      const gross = new Decimal((row._sum?.amount as any) ?? 0);
      const ref = new Decimal((row._sum?.refundedAmount as any) ?? 0);
      const net = gross.minus(ref);
      return net.isNegative() ? new Decimal(0) : net;
    };

    const totalVerifiedRevenue = verifiedByMethod.reduce(
      (acc, row) => acc.plus(netRowAmount(row as any)),
      new Decimal(0)
    );
    const excessTotal = netRowAmount(excessAggregate);

    return {
      verifiedRevenueTotal: totalVerifiedRevenue.toFixed(2),
      verifiedByMethod: verifiedByMethod.map((row: any) => ({
        method: row.method,
        count: row._count.id,
        amount: netRowAmount(row).toFixed(2),
      })),
      breakdownByStatus: statusCounts.map((row: any) => ({
        status: row.status,
        count: row._count.id,
        amount: new Decimal(row._sum.amount ?? 0).toFixed(2),
        refundedAmount: new Decimal(row._sum.refundedAmount ?? 0).toFixed(2),
      })),
      reconciliationExcess: {
        count: excessAggregate?._count?.id ?? 0,
        amount: excessTotal.toFixed(2),
      },
    };
  }

  async getGuestPaymentStatus(guestSession: GuestSessionContext, paymentIdentifier: string) {
    const trimmed = paymentIdentifier.trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);

    const payment = await prisma.payment.findFirst({
      where: {
        ...(isUuid ? { id: trimmed } : { providerOrderRef: trimmed }),
        order: {
          restaurantId: guestSession.restaurantId,
          guestSessionId: guestSession.id,
        },
      },
      include: {
        order: {
          include: {
            payments: true,
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundError('Payment record not found');
    }

    const paymentSummary = summarizeOrderPayments(
      payment.order.payments,
      payment.order.grandTotal
    );

    return {
      paymentId: payment.id,
      orderId: payment.orderId,
      orderNumber: payment.order.orderNumber,
      orderStatus: payment.order.status,
      method: payment.method,
      status: payment.status,
      amount: new Decimal(payment.amount).toFixed(2),
      currency: payment.currency,
      providerOrderRef: payment.providerOrderRef ?? null,
      providerPaymentRef: payment.providerPaymentRef ?? null,
      failureReason: payment.failureReason ?? null,
      verifiedAt: payment.verifiedAt ? payment.verifiedAt.toISOString() : null,
      paymentSummary,
    };
  }

  async recordGuestPaymentFailure(
    guestSession: GuestSessionContext,
    paymentIdentifier: string,
    input: RecordGuestPaymentFailureInput
  ) {
    const trimmed = paymentIdentifier.trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);

    const payment = await prisma.payment.findFirst({
      where: {
        ...(isUuid ? { id: trimmed } : { providerOrderRef: trimmed }),
        order: {
          restaurantId: guestSession.restaurantId,
          guestSessionId: guestSession.id,
        },
      },
      include: {
        order: {
          include: { payments: true },
        },
      },
    });

    if (!payment) {
      throw new NotFoundError('Payment record not found');
    }

    if (
      payment.status === PaymentStatus.SUCCEEDED ||
      payment.status === PaymentStatus.REFUNDED
    ) {
      const paymentSummary = summarizeOrderPayments(
        payment.order.payments,
        payment.order.grandTotal
      );
      return {
        recorded: false,
        paymentId: payment.id,
        orderId: payment.orderId,
        status: payment.status,
        failureReason: payment.failureReason ?? null,
        paymentSummary,
      };
    }

    const reasonText =
      input.reason?.trim() ||
      (input.cancelled
        ? 'Payment checkout was cancelled by customer'
        : 'Online payment could not be completed');

    const updatedOrder = await prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: { in: [PaymentStatus.INITIATED, PaymentStatus.PENDING] },
        },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: reasonText,
        },
      });

      await recordAuditLog(tx, {
        actorUserId: null,
        restaurantId: guestSession.restaurantId,
        action: 'GUEST_PAYMENT_ATTEMPT_FAILED',
        entityType: 'Payment',
        entityId: payment.id,
        metadata: {
          orderId: payment.orderId,
          code: input.code ?? null,
          cancelled: Boolean(input.cancelled),
          reason: reasonText,
        },
      });

      return tx.customerOrder.findUniqueOrThrow({
        where: { id: payment.orderId },
        include: { payments: true },
      });
    });

    const latestPayment =
      updatedOrder.payments.find((p) => p.id === payment.id) ?? payment;
    const paymentSummary = summarizeOrderPayments(
      updatedOrder.payments,
      updatedOrder.grandTotal
    );

    return {
      recorded: latestPayment.status === PaymentStatus.FAILED,
      paymentId: payment.id,
      orderId: payment.orderId,
      status: latestPayment.status,
      failureReason: latestPayment.failureReason ?? reasonText,
      paymentSummary,
    };
  }
}

export const paymentService = new PaymentService();
