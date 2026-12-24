import {
  CartStatus,
  GuestSessionStatus,
  ItemAvailability,
  MerchantOnboardingStatus,
  PaymentMethod,
  RestaurantStatus,
  TableOccupancyStatus,
  TableStatus,
} from '@prisma/client';
import { evaluateGuestPaymentMethods } from '../payment/paymentValidation.service.js';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  SubscriptionInactiveError,
} from '../../utils/errors.js';
import { canRestaurantReceiveOrders } from '../../utils/subscription.js';
import { getLocalLanIpv4Hosts } from '../../utils/networkOrigin.js';
import {
  buildQrMenuPath,
  generateSecureToken,
  hashGuestToken,
  hashQrToken,
  signTableQrToken,
  verifySignedTableQrToken,
} from '../../utils/token.js';
import { GuestSessionContext } from '../../types/express.js';
import { CreateGuestSessionInput } from './guest.schema.js';
import { isRestaurantSubdomain } from '../../utils/tenantHostname.js';

const GUEST_SESSION_TTL_HOURS = 12;
const MENU_CACHE_TTL_MS = 15_000;

async function queryBranchMenuData(restaurantId: string, branchId: string, now: Date) {
  const [categories, taxRules] = await Promise.all([
    prisma.menuCategory.findMany({
      where: {
        restaurantId,
        isActive: true,
        OR: [{ branchId: null }, { branchId }],
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        items: {
          where: {
            availabilityStatus: { not: ItemAvailability.UNAVAILABLE },
          },
          orderBy: { name: 'asc' },
          include: {
            modifierGroups: {
              orderBy: { sortOrder: 'asc' },
              include: {
                modifierGroup: {
                  include: {
                    options: {
                      where: { isAvailable: true },
                      orderBy: { sortOrder: 'asc' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.taxRule.findMany({
      where: {
        restaurantId,
        isActive: true,
        effectiveFrom: { lte: now },
        AND: [
          { OR: [{ branchId: null }, { branchId }] },
          { OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
        ],
      },
      orderBy: { name: 'asc' },
    }),
  ]);
  return { categories, taxRules };
}

type BranchMenuData = Awaited<ReturnType<typeof queryBranchMenuData>>;

interface CachedMenuEntry {
  expiresAt: number;
  data: BranchMenuData;
}

const guestMenuCache = new Map<string, CachedMenuEntry>();
const guestMenuInflight = new Map<string, Promise<BranchMenuData>>();

export function invalidateGuestMenuCache(restaurantId: string): void {
  const prefix = `${restaurantId}:`;
  for (const key of guestMenuCache.keys()) {
    if (key.startsWith(prefix)) {
      guestMenuCache.delete(key);
    }
  }
}

export class GuestSessionService {
  async getPublicMenu(slug: string, branchId?: string) {
    if (!isRestaurantSubdomain(slug)) throw new NotFoundError('Restaurant unavailable');
    const restaurant = await prisma.restaurant.findUnique({
      where: { slug },
      include: { branches: { where: { status: 'ACTIVE' }, orderBy: { id: 'asc' } }, subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!restaurant || restaurant.accountStatus !== 'ACTIVE' || !canRestaurantReceiveOrders(restaurant.status, restaurant.subscriptions[0] ?? null, new Date()) || !restaurant.branches[0]) {
      throw new NotFoundError('Restaurant unavailable');
    }
    const branches = restaurant.branches.map(({ id, name }) => ({ id, name }));
    const branch = branchId ? restaurant.branches.find((b) => b.id === branchId) : branches.length === 1 ? branches[0] : null;
    if (branchId && !branch) throw new NotFoundError('Branch unavailable');
    if (!branch) return { name: restaurant.name, slug: restaurant.slug, logoUrl: restaurant.logoUrl, branches, categories: [] };
    const { categories } = await queryBranchMenuData(restaurant.id, branch.id, new Date());
    return {
      name: restaurant.name, slug: restaurant.slug, logoUrl: restaurant.logoUrl, branches,
      categories: categories.map((category) => ({ name: category.name, items: category.items.map((item) => ({
        name: item.name, description: item.description, imageUrl: item.imageUrl,
        price: item.price.toString(), available: item.availabilityStatus === ItemAvailability.AVAILABLE,
      })) })),
    };
  }
  async getPublicDemoQrs() {
    if (!env.IS_PUBLIC_DEMO_QRS_ENABLED) {
      throw new NotFoundError('Public demo QR discovery is disabled');
    }

    const allowedSlugs = env.ALLOWED_DEMO_QR_SLUGS;
    if (allowedSlugs.length === 0) {
      throw new NotFoundError('Public demo QR discovery is disabled');
    }

    const now = new Date();
    // A publicly accessible production response does not need server LAN addresses.
    const lanHosts = env.NODE_ENV === 'production' ? [] : getLocalLanIpv4Hosts();

    const rows = await prisma.restaurant.findMany({
      where: {
        status: RestaurantStatus.ACTIVE,
        slug: { in: allowedSlugs },
      },
      orderBy: { createdAt: 'asc' },
      include: {
        subscriptions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { status: true, endsAt: true },
        },
        branches: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' },
          include: {
            tables: {
              where: { status: TableStatus.ACTIVE },
              orderBy: { tableCode: 'asc' },
              include: {
                qrTokens: {
                  where: { status: 'ACTIVE', revokedAt: null },
                  orderBy: { createdAt: 'desc' },
                  take: 1,
                  select: { id: true, expiresAt: true },
                },
              },
            },
          },
        },
      },
    });

    const restaurants = rows
      .filter((r) => canRestaurantReceiveOrders(r.status, r.subscriptions[0] ?? null, now))
      .map((r) => {
        const primaryBranch = r.branches[0];
        const tables = (r.branches ?? []).flatMap((branch) =>
          (branch.tables ?? [])
            .map((table) => {
              const activeQr = table.qrTokens?.[0];
              if (!activeQr) return null;
              if (activeQr.expiresAt && activeQr.expiresAt <= now) return null;
              return {
                id: table.id,
                tableCode: table.tableCode,
                displayName: table.displayName,
                branchId: branch.id,
                qrPath: buildQrMenuPath(
                  r.slug,
                  table.tableCode,
                  signTableQrToken(activeQr.id),
                  branch.id
                ),
              };
            })
            .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        );

        return {
          id: r.id,
          name: r.name,
          slug: r.slug,
          branchId: primaryBranch?.id ?? '',
          branchName: primaryBranch?.name ?? 'Main Branch',
          city: '',
          tables,
        };
      })
      .filter((r) => r.tables.length > 0)
      .sort((a, b) => {
        if (a.slug === 'abc-restaurant' && b.slug !== 'abc-restaurant') return -1;
        if (b.slug === 'abc-restaurant' && a.slug !== 'abc-restaurant') return 1;
        return 0;
      });

    return {
      lanHost: lanHosts[0] ?? null,
      lanHosts,
      restaurants,
    };
  }

  async createSessionFromQr(input: CreateGuestSessionInput) {
    const trimmedToken = input.token.trim();
    const signedQrId = verifySignedTableQrToken(trimmedToken);
    const tokenHash = hashQrToken(trimmedToken);
    const now = new Date();

    const qrToken = await prisma.qRToken.findUnique({
      where: signedQrId ? { id: signedQrId } : { tokenHash },
      include: {
        diningTable: {
          include: {
            branch: {
              include: {
                restaurant: {
                  include: {
                    paymentConfig: true,
                    subscriptions: {
                      take: 1,
                      orderBy: { createdAt: 'desc' },
                      select: { status: true, endsAt: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!qrToken || qrToken.status !== 'ACTIVE' || qrToken.revokedAt) {
      throw new NotFoundError('Invalid or revoked table QR code');
    }

    if (qrToken.expiresAt && qrToken.expiresAt <= now) {
      throw new BadRequestError('This table QR code has expired');
    }

    const table = qrToken.diningTable;
    const branch = table.branch;
    const restaurant = branch.restaurant;

    if (input.restaurantSlug && input.restaurantSlug !== restaurant.slug) {
      throw new BadRequestError('QR token does not match the specified restaurant');
    }

    if (input.tableCode && input.tableCode.trim().toUpperCase() !== table.tableCode) {
      throw new BadRequestError('QR token does not match the specified table');
    }

    if (table.status !== TableStatus.ACTIVE || branch.status !== 'ACTIVE') {
      throw new ForbiddenError('This dining table or branch is currently unavailable');
    }

    if (table.occupancyStatus === TableOccupancyStatus.RESERVED) {
      throw new ForbiddenError('This table is currently reserved. Please check with restaurant staff.');
    }

    const latestSub = restaurant.subscriptions[0] ?? null;
    if (!canRestaurantReceiveOrders(restaurant.status as RestaurantStatus, latestSub, now)) {
      throw new SubscriptionInactiveError(
        'This restaurant is currently not accepting QR orders.'
      );
    }

    const rawAccessToken = generateSecureToken(32);
    const accessTokenHash = hashGuestToken(rawAccessToken);
    const expiresAt = new Date(now.getTime() + GUEST_SESSION_TTL_HOURS * 60 * 60 * 1000);

    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.guestSession.create({
        data: {
          qrTokenId: qrToken.id,
          diningTableId: table.id,
          accessTokenHash,
          status: GuestSessionStatus.ACTIVE,
          expiresAt,
        },
      });

      await tx.cart.create({
        data: {
          guestSessionId: created.id,
          status: CartStatus.ACTIVE,
        },
      });

      return created;
    });

    const paymentAvailability = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: restaurant.payAtRestaurantEnabled,
      paymentConfig: (restaurant as any).paymentConfig ?? null,
    });

    return {
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
      },
      accessToken: rawAccessToken,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
        logoUrl: restaurant.logoUrl,
        payAtRestaurantEnabled: paymentAvailability.payAtRestaurantAvailable,
        onlinePaymentEnabled: paymentAvailability.onlinePaymentAvailable,
        otpVerificationEnabled: Boolean(restaurant.otpVerificationEnabled),
      },
      branch: {
        id: branch.id,
        name: branch.name,
      },
      table: {
        id: table.id,
        tableCode: table.tableCode,
        displayName: table.displayName,
      },
      availablePaymentMethods: paymentAvailability.availablePaymentMethods,
      paymentAvailability,
    };
  }

  async getGuestMenu(guestSession: GuestSessionContext) {
    const now = new Date();
    const cacheKey = `${guestSession.restaurantId}:${guestSession.branchId}`;
    const useCache = process.env.NODE_ENV !== 'test';

    let menuData: BranchMenuData;

    const cached = useCache ? guestMenuCache.get(cacheKey) : undefined;
    if (cached && cached.expiresAt > Date.now()) {
      menuData = cached.data;
    } else if (useCache) {
      let inflight = guestMenuInflight.get(cacheKey);
      if (!inflight) {
        inflight = queryBranchMenuData(
          guestSession.restaurantId,
          guestSession.branchId,
          now
        ).finally(() => {
          guestMenuInflight.delete(cacheKey);
        });
        guestMenuInflight.set(cacheKey, inflight);
      }
      menuData = await inflight;
      if (guestMenuCache.size >= 500) {
        guestMenuCache.clear();
      }
      guestMenuCache.set(cacheKey, {
        expiresAt: Date.now() + MENU_CACHE_TTL_MS,
        data: menuData,
      });
    } else {
      menuData = await queryBranchMenuData(
        guestSession.restaurantId,
        guestSession.branchId,
        now
      );
    }

    const { categories, taxRules } = menuData;

    const paymentAvailability = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: guestSession.payAtRestaurantEnabled,
      paymentConfig: guestSession.paymentConfig
        ? {
            onboardingStatus: guestSession.paymentConfig.onboardingStatus as MerchantOnboardingStatus,
            linkedAccountId: guestSession.paymentConfig.linkedAccountId,
            onlinePaymentEnabled: guestSession.paymentConfig.onlinePaymentEnabled,
            platformSuspended: guestSession.paymentConfig.platformSuspended,
            suspensionReason: guestSession.paymentConfig.suspensionReason,
          }
        : null,
    });

    return {
      restaurant: {
        id: guestSession.restaurantId,
        name: guestSession.restaurantName,
        slug: guestSession.restaurantSlug,
        logoUrl: guestSession.restaurantLogoUrl,
        payAtRestaurantEnabled: paymentAvailability.payAtRestaurantAvailable,
        onlinePaymentEnabled: paymentAvailability.onlinePaymentAvailable,
        otpVerificationEnabled: Boolean(guestSession.otpVerificationEnabled),
      },
      branch: {
        id: guestSession.branchId,
        name: guestSession.branchName,
      },
      table: {
        id: guestSession.diningTableId,
        tableCode: guestSession.tableCode,
        displayName: guestSession.tableDisplayName,
      },
      availablePaymentMethods: paymentAvailability.availablePaymentMethods,
      paymentAvailability,
      categories: categories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        sortOrder: cat.sortOrder,
        items: cat.items.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description,
          imageUrl: item.imageUrl,
          price: item.price.toString(),
          isVeg: item.isVeg,
          availabilityStatus: item.availabilityStatus,
          isOrderable: item.availabilityStatus === ItemAvailability.AVAILABLE,
          modifierGroups: item.modifierGroups.map((mg) => ({
            id: mg.modifierGroup.id,
            name: mg.modifierGroup.name,
            minSelect: mg.modifierGroup.minSelect,
            maxSelect: mg.modifierGroup.maxSelect,
            isRequired: mg.modifierGroup.isRequired,
            options: mg.modifierGroup.options.map((opt) => ({
              id: opt.id,
              name: opt.name,
              priceDelta: opt.priceDelta.toString(),
            })),
          })),
        })),
      })),
      taxRules: taxRules.map((tr) => ({
        id: tr.id,
        name: tr.name,
        rate: tr.rate.toString(),
        calculationType: tr.calculationType,
      })),
    };
  }
}

export const guestSessionService = new GuestSessionService();
