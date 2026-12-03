import crypto from 'crypto';
import {
  MerchantOnboardingStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RouteSettlementStatus,
  RouteTransferStatus,
} from '@prisma/client';
import { Decimal } from 'decimal.js';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { recordAuditLog } from '../../utils/audit.js';
import { realtimeEmitter } from '../../realtime/realtimeEmitter.js';
import { GuestSessionContext } from '../../types/express.js';
import { invalidateGuestMenuCache } from '../guest/guestSession.service.js';
import { PaymentGatewayAdapter, paymentGatewayAdapter } from './paymentProvider.js';
import {
  CreateGatewayOrderInput,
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

export class PaymentService {
  constructor(private readonly gateway: PaymentGatewayAdapter = paymentGatewayAdapter) {}

  async createGatewayOrder(guestSession: GuestSessionContext, input: CreateGatewayOrderInput) {
    const order = await prisma.customerOrder.findFirst({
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

    const alreadyPaid = order.payments.some((p) => p.status === PaymentStatus.SUCCEEDED);
    if (alreadyPaid) {
      throw new ConflictError('This order has already been paid');
    }

    // Resolve restaurant payment configuration strictly from server-side DB context
    const restaurantConfig =
      (order as any).restaurant?.paymentConfig ??
      (await prisma.restaurantPaymentConfig?.findUnique?.({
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

    const split = calculateRouteTransferSplit(order.grandTotal, restaurantConfig.platformFeeBps ?? 0);
    if (split.transferAmountPaise <= 0) {
      throw new BadRequestError('Calculated merchant transfer amount must be positive.');
    }

    // Reuse an existing active gateway order if already generated for this order
    const reusablePayment = order.payments.find(
      (p) =>
        p.method === PaymentMethod.ONLINE &&
        p.providerOrderRef &&
        (p.status === PaymentStatus.INITIATED || p.status === PaymentStatus.PENDING)
    );

    if (reusablePayment && reusablePayment.providerOrderRef) {
      return {
        paymentId: reusablePayment.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        provider: reusablePayment.provider,
        keyId: env.RAZORPAY_KEY_ID,
        providerOrderId: reusablePayment.providerOrderRef,
        linkedAccountId: reusablePayment.linkedAccountId ?? restaurantConfig.linkedAccountId,
        amount: split.grossAmountDecimal,
        amountPaise: split.grossPaise,
        currency: reusablePayment.currency,
      };
    }

    const holdHours = Math.max(0, restaurantConfig.settlementHoldHours ?? 0);
    const onHold = holdHours > 0;
    const onHoldUntil = onHold ? Math.floor(Date.now() / 1000) + holdHours * 3600 : undefined;

    const gatewayOrder = await this.gateway.createOrder({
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

    const pendingOnlineWithoutRef = order.payments.find(
      (p) =>
        p.method === PaymentMethod.ONLINE &&
        !p.providerOrderRef &&
        p.status === PaymentStatus.INITIATED
    );

    const routeFields = {
      restaurantId: order.restaurantId,
      paymentConfigId: restaurantConfig.id,
      linkedAccountId: restaurantConfig.linkedAccountId,
      transferAmount: split.transferAmountDecimal,
      platformFeeAmount: split.platformFeeDecimal,
      transferStatus: RouteTransferStatus.PENDING,
      settlementStatus: onHold ? RouteSettlementStatus.ON_HOLD : RouteSettlementStatus.PENDING,
      provider: this.gateway.providerName,
      providerOrderRef: gatewayOrder.providerOrderId,
      status: PaymentStatus.PENDING,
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
          amount: order.grandTotal,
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
      const updated = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.SUCCEEDED,
          providerPaymentRef: input.razorpayPaymentId,
          verifiedAt: now,
          failureReason: null,
        },
      });

      const promotedToKds = await this.promoteOrderToKdsIfAwaitingPayment(
        tx,
        order,
        'Online payment cryptographically verified; order sent to KDS'
      );

      if ((payment as any).paymentConfigId && typeof tx.restaurantPaymentConfig?.update === 'function') {
        await tx.restaurantPaymentConfig.update({
          where: { id: (payment as any).paymentConfigId },
          data: { lastPaymentSuccessAt: now },
        });
      }

      return { updated, promotedToKds };
    };

    const { updated, promotedToKds } =
      typeof prisma.$transaction === 'function'
        ? await prisma.$transaction(runVerifyDb)
        : await runVerifyDb(prisma);

    if (promotedToKds) {
      realtimeEmitter.emitOrderCreated({
        id: order.id,
        orderNumber: order.orderNumber,
        restaurantId: order.restaurantId,
        branchId: order.branchId,
        diningTableId: order.diningTableId,
        guestSessionId: order.guestSessionId,
        status: OrderStatus.PENDING,
        estimatedPrepMinutes: order.estimatedPrepMinutes,
        grandTotal: order.grandTotal ? new Decimal(order.grandTotal).toFixed(2) : undefined,
      });
    }

    realtimeEmitter.emitPaymentUpdated(
      {
        id: order.id,
        orderNumber: order.orderNumber,
        restaurantId: order.restaurantId,
        branchId: order.branchId,
        diningTableId: order.diningTableId,
        guestSessionId: order.guestSessionId,
        status: promotedToKds ? OrderStatus.PENDING : order.status,
        estimatedPrepMinutes: order.estimatedPrepMinutes,
      },
      {
        id: updated.id,
        method: updated.method,
        status: updated.status,
        amount: new Decimal(updated.amount).toFixed(2),
        verifiedAt: updated.verifiedAt,
      }
    );

    return {
      verified: true,
      idempotentReplay: false,
      payment: {
        id: updated.id,
        status: updated.status,
        method: updated.method,
        amount: new Decimal(updated.amount).toFixed(2),
        verifiedAt: updated.verifiedAt,
      },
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
    const transferEntity = parsed.payload?.transfer?.entity;
    const settlementEntity = parsed.payload?.settlement?.entity;
    const productEntity = parsed.payload?.product?.entity;
    const accountEntity = parsed.payload?.account?.entity;

    const providerOrderId = paymentEntity?.order_id;
    const providerPaymentId = paymentEntity?.id;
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
          `${eventType}:${providerOrderId ?? ''}:${providerPaymentId ?? ''}:${providerTransferId ?? ''}:${linkedAccountId ?? ''}:${settlementEntity?.id ?? ''}:${paymentEntity?.status ?? ''}`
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
        linkedAccountId: linkedAccountId ?? null,
        amountPaise: paymentEntity?.amount ?? transferEntity?.amount ?? null,
        status:
          paymentEntity?.status ??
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

      let updatedPayment = null;
      let promotedToKds = false;
      let onboardingRestaurantId: string | null = null;
      const now = new Date();

      if (payment) {
        const expectedPaise = new Decimal(payment.amount)
          .times(100)
          .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
          .toNumber();

        if (eventType === 'payment.captured' || eventType === 'order.paid') {
          const capturedPaise = paymentEntity?.amount ?? 0;
          if (capturedPaise >= expectedPaise && payment.status !== PaymentStatus.SUCCEEDED) {
            updatedPayment = await tx.payment.update({
              where: { id: payment.id },
              data: {
                status: PaymentStatus.SUCCEEDED,
                providerPaymentRef: providerPaymentId ?? payment.providerPaymentRef,
                verifiedAt: now,
                failureReason: null,
              },
            });

            if (payment.order) {
              promotedToKds = await this.promoteOrderToKdsIfAwaitingPayment(
                tx,
                payment.order,
                `Payment captured via webhook (${eventType}); order sent to KDS`
              );
            }

            if (
              payment.paymentConfigId &&
              typeof tx.restaurantPaymentConfig?.update === 'function'
            ) {
              await tx.restaurantPaymentConfig.update({
                where: { id: payment.paymentConfigId },
                data: { lastPaymentSuccessAt: now },
              });
            }
          }
        } else if (eventType === 'payment.failed') {
          if (payment.status !== PaymentStatus.SUCCEEDED) {
            updatedPayment = await tx.payment.update({
              where: { id: payment.id },
              data: {
                status: PaymentStatus.FAILED,
                providerPaymentRef: providerPaymentId ?? payment.providerPaymentRef,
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
          if (payment.status === PaymentStatus.SUCCEEDED) {
            updatedPayment = await tx.payment.update({
              where: { id: payment.id },
              data: { status: PaymentStatus.REFUNDED },
            });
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
        updatedOrder: payment?.order ?? null,
        updatedPayment,
        promotedToKds,
        onboardingRestaurantId,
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
        }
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

  async settleOfflinePayment(
    restaurantId: string,
    orderId: string,
    input: SettleOfflinePaymentInput,
    actorUserId: string
  ) {
    const order = await prisma.customerOrder.findFirst({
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

    const alreadyPaid = order.payments.some((p) => p.status === PaymentStatus.SUCCEEDED);
    if (alreadyPaid) {
      throw new ConflictError('Order payment is already settled');
    }

    const now = new Date();
    const pendingOffline = order.payments.find(
      (p) => p.method === PaymentMethod.PAY_AT_RESTAURANT && p.status === PaymentStatus.PENDING
    );

    const settledPayment = await prisma.$transaction(async (tx) => {
      const payment = pendingOffline
        ? await tx.payment.update({
            where: { id: pendingOffline.id },
            data: {
              restaurantId,
              provider: input.channel,
              status: PaymentStatus.SUCCEEDED,
              providerPaymentRef: input.reference || 'CASHIER_SETTLED',
              verifiedAt: now,
            },
          })
        : await tx.payment.create({
            data: {
              orderId: order.id,
              restaurantId,
              provider: input.channel,
              method: PaymentMethod.PAY_AT_RESTAURANT,
              status: PaymentStatus.SUCCEEDED,
              amount: order.grandTotal,
              currency: 'INR',
              transferStatus: RouteTransferStatus.NOT_APPLICABLE,
              providerPaymentRef: input.reference || 'CASHIER_SETTLED',
              idempotencyKey: `offline_${order.id}_${crypto.randomUUID()}`,
              verifiedAt: now,
            },
          });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'OFFLINE_PAYMENT_SETTLED',
        entityType: 'Payment',
        entityId: payment.id,
        metadata: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          channel: input.channel,
          amount: new Decimal(payment.amount).toFixed(2),
        },
      });

      return payment;
    });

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
      }
    );

    return {
      id: settledPayment.id,
      orderId: order.id,
      method: settledPayment.method,
      provider: settledPayment.provider,
      status: settledPayment.status,
      amount: new Decimal(settledPayment.amount).toFixed(2),
      verifiedAt: settledPayment.verifiedAt,
    };
  }

  async getVerifiedRevenueSummary(restaurantId: string, branchId?: string) {
    const orderFilter: Prisma.CustomerOrderWhereInput = {
      restaurantId,
      ...(branchId ? { branchId } : {}),
    };

    const [verifiedByMethod, statusCounts] = await Promise.all([
      prisma.payment.groupBy({
        by: ['method'],
        where: {
          order: orderFilter,
          status: PaymentStatus.SUCCEEDED,
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.payment.groupBy({
        by: ['status'],
        where: { order: orderFilter },
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    const totalVerifiedRevenue = verifiedByMethod.reduce(
      (acc, row) => acc.plus(new Decimal(row._sum.amount ?? 0)),
      new Decimal(0)
    );

    return {
      verifiedRevenueTotal: totalVerifiedRevenue.toFixed(2),
      verifiedByMethod: verifiedByMethod.map((row) => ({
        method: row.method,
        count: row._count.id,
        amount: new Decimal(row._sum.amount ?? 0).toFixed(2),
      })),
      breakdownByStatus: statusCounts.map((row) => ({
        status: row.status,
        count: row._count.id,
        amount: new Decimal(row._sum.amount ?? 0).toFixed(2),
      })),
    };
  }
}

export const paymentService = new PaymentService();
