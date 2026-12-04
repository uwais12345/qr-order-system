import crypto from 'crypto';
import { GuestSessionStatus, Prisma, TableOccupancyStatus, TableStatus } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildQrMenuPath, hashQrToken, signTableQrToken } from '../../utils/token.js';
import { recordAuditLog } from '../../utils/audit.js';
import { CreateTableInput, RotateQrInput, UpdateTableInput } from './table.schema.js';

export class TableService {
  async listTables(restaurantId: string, branchId?: string) {
    const tables = await prisma.diningTable.findMany({
      where: {
        branch: {
          restaurantId,
          ...(branchId ? { id: branchId } : {}),
        },
      },
      orderBy: [{ branchId: 'asc' }, { tableCode: 'asc' }],
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            restaurant: { select: { slug: true } },
          },
        },
        qrTokens: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            status: true,
            createdAt: true,
            expiresAt: true,
          },
        },
      },
    });

    return tables.map((table) => {
      const activeQr = table.qrTokens?.[0];
      const slug = table.branch?.restaurant?.slug;
      const qrPath =
        activeQr && slug
          ? buildQrMenuPath(slug, table.tableCode, signTableQrToken(activeQr.id), table.branchId)
          : null;
      return {
        ...table,
        qrPath,
      };
    });
  }

  async createTable(restaurantId: string, input: CreateTableInput, actorUserId: string) {
    const [branch, existingTable, tableCount, latestSub] = await Promise.all([
      prisma.branch.findFirst({
        where: { id: input.branchId, restaurantId },
        include: { restaurant: { select: { slug: true } } },
      }),
      prisma.diningTable.findUnique({
        where: {
          branchId_tableCode: {
            branchId: input.branchId,
            tableCode: input.tableCode.toUpperCase(),
          },
        },
      }),
      prisma.diningTable.count({
        where: { branch: { restaurantId } },
      }),
      prisma.restaurantSubscription.findFirst({
        where: { restaurantId },
        orderBy: { createdAt: 'desc' },
        include: { plan: true },
      }),
    ]);

    if (!branch) {
      throw new NotFoundError('Branch not found for this restaurant');
    }
    if (existingTable) {
      throw new ConflictError(`Table code "${input.tableCode}" already exists in this branch`);
    }

    const featureConfig = latestSub?.plan?.featureConfig as { maxTables?: number } | null;
    if (featureConfig?.maxTables && tableCount >= featureConfig.maxTables) {
      throw new ForbiddenError(
        `Your current plan allows a maximum of ${featureConfig.maxTables} dining tables`
      );
    }

    const qrTokenId = crypto.randomUUID();
    const rawToken = signTableQrToken(qrTokenId);
    const tokenHash = hashQrToken(rawToken);
    const normalizedCode = input.tableCode.toUpperCase();

    return prisma.$transaction(async (tx) => {
      const table = await tx.diningTable.create({
        data: {
          branchId: branch.id,
          tableCode: normalizedCode,
          displayName: input.displayName,
          capacity: input.capacity,
          status: TableStatus.ACTIVE,
          occupancyStatus: input.occupancyStatus ?? TableOccupancyStatus.AVAILABLE,
        },
      });

      const qrToken = await tx.qRToken.create({
        data: {
          id: qrTokenId,
          diningTableId: table.id,
          tokenHash,
          status: 'ACTIVE',
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        },
        select: {
          id: true,
          status: true,
          createdAt: true,
          expiresAt: true,
        },
      });

      const issuedRawToken = qrToken.id === qrTokenId ? rawToken : signTableQrToken(qrToken.id);

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'TABLE_CREATED',
        entityType: 'DiningTable',
        entityId: table.id,
        metadata: { branchId: branch.id, tableCode: table.tableCode },
      });

      return {
        table,
        qrToken,
        qrCredentials: {
          rawToken: issuedRawToken,
          qrPath: buildQrMenuPath(branch.restaurant.slug, table.tableCode, issuedRawToken, branch.id),
        },
      };
    });
  }

  async updateTable(
    restaurantId: string,
    tableId: string,
    input: UpdateTableInput,
    actorUserId: string
  ) {
    const existing = await prisma.diningTable.findFirst({
      where: {
        id: tableId,
        branch: { restaurantId },
      },
    });

    if (!existing) {
      throw new NotFoundError('Dining table not found for this restaurant');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.diningTable.update({
        where: { id: tableId },
        data: {
          displayName: input.displayName,
          capacity: input.capacity,
          status: input.status,
          occupancyStatus: input.occupancyStatus,
        },
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'TABLE_UPDATED',
        entityType: 'DiningTable',
        entityId: tableId,
        metadata: input as Prisma.InputJsonValue,
      });

      return updated;
    });
  }

  async rotateQrToken(
    restaurantId: string,
    tableId: string,
    input: RotateQrInput,
    actorUserId: string
  ) {
    const table = await prisma.diningTable.findFirst({
      where: {
        id: tableId,
        branch: { restaurantId },
      },
      include: {
        branch: {
          include: { restaurant: { select: { slug: true } } },
        },
      },
    });

    if (!table) {
      throw new NotFoundError('Dining table not found for this restaurant');
    }

    const qrTokenId = crypto.randomUUID();
    const rawToken = signTableQrToken(qrTokenId);
    const tokenHash = hashQrToken(rawToken);
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      await tx.qRToken.updateMany({
        where: { diningTableId: table.id, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: now },
      });

      await tx.guestSession.updateMany({
        where: { diningTableId: table.id, status: GuestSessionStatus.ACTIVE },
        data: { status: GuestSessionStatus.CLOSED },
      });

      const qrToken = await tx.qRToken.create({
        data: {
          id: qrTokenId,
          diningTableId: table.id,
          tokenHash,
          status: 'ACTIVE',
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        },
        select: {
          id: true,
          status: true,
          createdAt: true,
          expiresAt: true,
        },
      });

      const issuedRawToken = qrToken.id === qrTokenId ? rawToken : signTableQrToken(qrToken.id);

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'QR_TOKEN_ROTATED',
        entityType: 'DiningTable',
        entityId: table.id,
        metadata: { newTokenId: qrToken.id, tableCode: table.tableCode },
      });

      return {
        tableId: table.id,
        qrToken,
        qrCredentials: {
          rawToken: issuedRawToken,
          qrPath: buildQrMenuPath(
            table.branch.restaurant.slug,
            table.tableCode,
            issuedRawToken,
            table.branchId
          ),
        },
      };
    });
  }

  async revokeQrTokens(restaurantId: string, tableId: string, actorUserId: string) {
    const table = await prisma.diningTable.findFirst({
      where: {
        id: tableId,
        branch: { restaurantId },
      },
    });

    if (!table) {
      throw new NotFoundError('Dining table not found for this restaurant');
    }

    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const result = await tx.qRToken.updateMany({
        where: { diningTableId: table.id, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: now },
      });

      await tx.guestSession.updateMany({
        where: { diningTableId: table.id, status: GuestSessionStatus.ACTIVE },
        data: { status: GuestSessionStatus.CLOSED },
      });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'QR_TOKEN_REVOKED',
        entityType: 'DiningTable',
        entityId: table.id,
        metadata: { revokedCount: result.count, tableCode: table.tableCode },
      });

      return { tableId: table.id, revokedCount: result.count };
    });
  }

  async deleteTable(restaurantId: string, tableId: string, actorUserId: string) {
    const existing = await prisma.diningTable.findFirst({
      where: {
        id: tableId,
        branch: { restaurantId },
      },
      include: {
        _count: {
          select: {
            orders: true,
            guestSessions: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundError('Dining table not found for this restaurant');
    }

    if (existing._count.orders > 0 || existing._count.guestSessions > 0) {
      throw new ConflictError(
        'Cannot delete a dining table with existing guest sessions or order history. Set table status to INACTIVE instead.'
      );
    }

    return prisma.$transaction(async (tx) => {
      await tx.diningTable.delete({ where: { id: tableId } });

      await recordAuditLog(tx, {
        actorUserId,
        restaurantId,
        action: 'TABLE_DELETED',
        entityType: 'DiningTable',
        entityId: tableId,
        metadata: { tableCode: existing.tableCode, branchId: existing.branchId },
      });

      return { deletedTableId: tableId, tableCode: existing.tableCode };
    });
  }
}

export const tableService = new TableService();
