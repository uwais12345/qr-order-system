import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { OrderStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { isAllowedTenantOrigin } from '../utils/tenantCors.js';
import { mapOrderStatusToCustomerStage } from '../utils/orderHelpers.js';
import { RealtimeRooms } from './rooms.js';
import { authenticateSocketConnection, registerSocketHandlers } from './socketAuth.js';

export interface RealtimeOrderSummary {
  id: string;
  orderNumber: string;
  restaurantId: string;
  branchId: string;
  diningTableId: string;
  guestSessionId: string;
  status: OrderStatus;
  estimatedPrepMinutes: number | null;
  grandTotal?: string;
}

export interface RealtimeEventEnvelope<T = unknown> {
  schemaVersion: '1.0';
  eventType: string;
  timestamp: string;
  resource: {
    type: 'CustomerOrder';
    id: string;
    orderNumber: string;
    restaurantId: string;
    branchId: string;
  };
  payload: T;
}

let ioInstance: SocketIOServer | null = null;

export function initRealtime(httpServer: http.Server): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    // CORS response headers cover polling. Enforce the same origin policy
    // for the initial Engine.IO handshake, including WebSocket-only clients.
    allowRequest(req, callback) {
      void isAllowedTenantOrigin(req.headers.origin, env.ALLOWED_ORIGINS, env.NODE_ENV)
        .then((allowed) => callback(null, allowed), () => callback(null, false));
    },
    cors: {
      origin(requestOrigin, callback) {
        void isAllowedTenantOrigin(requestOrigin, env.ALLOWED_ORIGINS, env.NODE_ENV)
          .then((allowed) => callback(allowed ? null : new Error('Origin not allowed by CORS'), allowed), () => callback(new Error('Origin not allowed by CORS'), false));
      },
      credentials: true,
    },
  });

  io.use(authenticateSocketConnection);

  io.on('connection', (socket) => {
    logger.debug({ socketId: socket.id, actor: socket.data.actor?.type }, 'Socket connected');
    registerSocketHandlers(socket);
  });

  ioInstance = io;
  return io;
}

export function getRealtimeIO(): SocketIOServer | null {
  return ioInstance;
}

function buildOrderEnvelope<T>(
  eventType: string,
  order: RealtimeOrderSummary,
  payload: T
): RealtimeEventEnvelope<T> {
  return {
    schemaVersion: '1.0',
    eventType,
    timestamp: new Date().toISOString(),
    resource: {
      type: 'CustomerOrder',
      id: order.id,
      orderNumber: order.orderNumber,
      restaurantId: order.restaurantId,
      branchId: order.branchId,
    },
    payload,
  };
}

class RealtimeEmitter {
  emitOrderCreated(order: RealtimeOrderSummary): void {
    if (!ioInstance) return;

    const event = buildOrderEnvelope('order:created', order, {
      status: order.status,
      customerStage: mapOrderStatusToCustomerStage(order.status),
      estimatedPrepMinutes: order.estimatedPrepMinutes,
      grandTotal: order.grandTotal,
      diningTableId: order.diningTableId,
    });

    ioInstance
      .to(RealtimeRooms.restaurantKitchen(order.restaurantId))
      .to(RealtimeRooms.branchKitchen(order.branchId))
      .to(RealtimeRooms.restaurantAdmin(order.restaurantId))
      .to(RealtimeRooms.superAdmin())
      .to(RealtimeRooms.guestSession(order.guestSessionId))
      .emit('order:created', event);
  }

  emitOrderStatusUpdated(
    order: RealtimeOrderSummary,
    meta: { fromStatus: OrderStatus | null; toStatus: OrderStatus; reason?: string | null }
  ): void {
    if (!ioInstance) return;

    const event = buildOrderEnvelope('order:status_updated', order, {
      fromStatus: meta.fromStatus,
      toStatus: meta.toStatus,
      customerStage: mapOrderStatusToCustomerStage(meta.toStatus),
      estimatedPrepMinutes: order.estimatedPrepMinutes,
      reason: meta.reason ?? null,
    });

    ioInstance
      .to(RealtimeRooms.restaurantKitchen(order.restaurantId))
      .to(RealtimeRooms.branchKitchen(order.branchId))
      .to(RealtimeRooms.restaurantAdmin(order.restaurantId))
      .to(RealtimeRooms.superAdmin())
      .to(RealtimeRooms.guestSession(order.guestSessionId))
      .to(RealtimeRooms.order(order.id))
      .emit('order:status_updated', event);
  }

  emitOrderEstimateUpdated(order: RealtimeOrderSummary): void {
    if (!ioInstance) return;

    const event = buildOrderEnvelope('order:estimate_updated', order, {
      status: order.status,
      estimatedPrepMinutes: order.estimatedPrepMinutes,
    });

    ioInstance
      .to(RealtimeRooms.restaurantKitchen(order.restaurantId))
      .to(RealtimeRooms.branchKitchen(order.branchId))
      .to(RealtimeRooms.restaurantAdmin(order.restaurantId))
      .to(RealtimeRooms.guestSession(order.guestSessionId))
      .to(RealtimeRooms.order(order.id))
      .emit('order:estimate_updated', event);
  }

  emitPaymentUpdated(
    order: RealtimeOrderSummary,
    payment: {
      id: string;
      method: PaymentMethod;
      status: PaymentStatus;
      amount: string;
      verifiedAt: Date | null;
      isReconciliationExcess?: boolean;
      refundedAmount?: string;
    },
    paymentSummary?: {
      paymentStatus: string;
      paidAmount: string;
      remainingBalance: string;
      refundedAmount: string;
      hasReconciliationExcess: boolean;
    }
  ): void {
    if (!ioInstance) return;

    const event = buildOrderEnvelope('payment:updated', order, {
      paymentId: payment.id,
      method: payment.method,
      status: payment.status,
      amount: payment.amount,
      verifiedAt: payment.verifiedAt,
      ...(payment.isReconciliationExcess !== undefined
        ? { isReconciliationExcess: payment.isReconciliationExcess }
        : {}),
      ...(payment.refundedAmount !== undefined ? { refundedAmount: payment.refundedAmount } : {}),
      ...(paymentSummary ? { paymentSummary } : {}),
    });

    ioInstance
      .to(RealtimeRooms.restaurantKitchen(order.restaurantId))
      .to(RealtimeRooms.restaurantAdmin(order.restaurantId))
      .to(RealtimeRooms.superAdmin())
      .to(RealtimeRooms.guestSession(order.guestSessionId))
      .to(RealtimeRooms.order(order.id))
      .emit('payment:updated', event);
  }

  emitMenuUpdated(
    restaurantId: string,
    meta: {
      action: string;
      entityType: 'MenuCategory' | 'MenuItem' | 'ModifierGroup' | 'TaxRule';
      entityId?: string;
      branchId?: string | null;
    }
  ): void {
    if (!ioInstance) return;

    const event = {
      schemaVersion: '1.0' as const,
      eventType: 'menu:updated',
      timestamp: new Date().toISOString(),
      resource: {
        type: meta.entityType,
        id: meta.entityId ?? restaurantId,
        restaurantId,
        branchId: meta.branchId ?? null,
      },
      payload: {
        action: meta.action,
      },
    };

    ioInstance
      .to(RealtimeRooms.restaurantGuests(restaurantId))
      .to(RealtimeRooms.restaurantAdmin(restaurantId))
      .to(RealtimeRooms.restaurantKitchen(restaurantId))
      .emit('menu:updated', event);
  }

  emitRestaurantUpdated(
    restaurantId: string,
    meta: {
      action: string;
      status?: string;
      payAtRestaurantEnabled?: boolean;
      onlinePaymentEnabled?: boolean;
      onboardingStatus?: string;
      platformSuspended?: boolean;
      eventType?: string;
      branchId?: string;
    }
  ): void {
    if (!ioInstance) return;

    const event = {
      schemaVersion: '1.0' as const,
      eventType: 'restaurant:updated',
      timestamp: new Date().toISOString(),
      resource: {
        type: 'Restaurant',
        id: restaurantId,
        restaurantId,
        branchId: meta.branchId ?? null,
      },
      payload: {
        action: meta.action,
        status: meta.status,
        payAtRestaurantEnabled: meta.payAtRestaurantEnabled,
        onlinePaymentEnabled: meta.onlinePaymentEnabled,
        onboardingStatus: meta.onboardingStatus,
        platformSuspended: meta.platformSuspended,
        eventType: meta.eventType,
      },
    };

    ioInstance
      .to(RealtimeRooms.restaurantGuests(restaurantId))
      .to(RealtimeRooms.restaurantAdmin(restaurantId))
      .to(RealtimeRooms.restaurantKitchen(restaurantId))
      .to(RealtimeRooms.superAdmin())
      .emit('restaurant:updated', event);
  }

  disconnectUserSockets(userId: string, reason = 'SESSION_REVOKED'): void {
    if (!ioInstance) return;
    const room = ioInstance.in(RealtimeRooms.user(userId));
    room.emit('auth:revoked', { reason });
    room.disconnectSockets(true);
  }

  disconnectSessionSockets(
    _userId: string,
    sessionId: string,
    reason = 'LOGOUT'
  ): void {
    if (!ioInstance || !sessionId) return;
    const room = ioInstance.in(RealtimeRooms.session(sessionId));
    room.emit('auth:revoked', { reason, sessionId });
    room.disconnectSockets(true);
  }

  async syncUserRestaurantSocketAccess(
    userId: string,
    restaurantId: string,
    update: { active: boolean; role?: string }
  ): Promise<void> {
    if (!ioInstance) return;
    const sockets = await ioInstance.in(RealtimeRooms.user(userId)).fetchSockets();
    for (const sock of sockets) {
      const actor = sock.data?.actor as
        | {
            type?: string;
            platformRole?: string;
            memberships?: { restaurantId: string; role: string }[];
          }
        | undefined;
      if (!actor || actor.type !== 'STAFF' || actor.platformRole === 'SUPER_ADMIN') {
        continue;
      }

      const currentMemberships = Array.isArray(actor.memberships) ? actor.memberships : [];
      if (!update.active) {
        actor.memberships = currentMemberships.filter((m) => m.restaurantId !== restaurantId);
        await sock.leave(RealtimeRooms.restaurantAdmin(restaurantId));
        await sock.leave(RealtimeRooms.restaurantKitchen(restaurantId));

        const branchRooms = (sock.data?.branchRoomsByRestaurant?.[restaurantId] ?? []) as string[];
        for (const r of branchRooms) {
          await sock.leave(r);
        }
        if (sock.data?.branchRoomsByRestaurant) {
          delete sock.data.branchRoomsByRestaurant[restaurantId];
        }

        const orderRooms = (sock.data?.orderRoomsByRestaurant?.[restaurantId] ?? []) as string[];
        for (const r of orderRooms) {
          await sock.leave(r);
        }
        if (sock.data?.orderRoomsByRestaurant) {
          delete sock.data.orderRoomsByRestaurant[restaurantId];
        }

        sock.emit('auth:restaurant_revoked', {
          reason: 'MEMBERSHIP_DEACTIVATED',
          restaurantId,
        });
      } else if (update.role) {
        const idx = currentMemberships.findIndex((m) => m.restaurantId === restaurantId);
        if (idx >= 0) {
          currentMemberships[idx] = { restaurantId, role: update.role };
        } else {
          currentMemberships.push({ restaurantId, role: update.role });
        }
        actor.memberships = currentMemberships;
        await sock.join(RealtimeRooms.restaurantKitchen(restaurantId));
        if (update.role === 'OWNER') {
          await sock.join(RealtimeRooms.restaurantAdmin(restaurantId));
        } else {
          await sock.leave(RealtimeRooms.restaurantAdmin(restaurantId));
        }
        sock.emit('auth:role_updated', {
          reason: 'ROLE_UPDATED',
          restaurantId,
          role: update.role,
        });
      }
    }
  }

  async evictRestaurantStaffSockets(
    restaurantId: string,
    reason = 'RESTAURANT_SUSPENDED'
  ): Promise<void> {
    if (!ioInstance) return;
    const rooms = [
      RealtimeRooms.restaurantKitchen(restaurantId),
      RealtimeRooms.restaurantAdmin(restaurantId),
      RealtimeRooms.restaurantGuests(restaurantId),
    ];
    const visited = new Set<string>();
    for (const roomName of rooms) {
      const sockets = await ioInstance.in(roomName).fetchSockets();
      for (const sock of sockets) {
        if (visited.has(sock.id)) continue;
        visited.add(sock.id);
        const actor = sock.data?.actor as
          | { type?: string; platformRole?: string }
          | undefined;
        if (!actor || (actor.type !== 'STAFF' && actor.type !== 'GUEST') || actor.platformRole === 'SUPER_ADMIN') {
          continue;
        }
        sock.emit('auth:revoked', { reason, restaurantId });
        sock.disconnect(true);
      }
    }
  }
}

export const realtimeEmitter = new RealtimeEmitter();
