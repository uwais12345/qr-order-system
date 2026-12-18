import crypto from 'crypto';
import {
  DemoRequestStatus,
  PlatformRole,
  Prisma,
  RestaurantRole,
  RestaurantStatus,
  SubscriptionStatus,
  TaxCalculationType,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { hashPassword } from '../../utils/password.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordAuditLog } from '../../utils/audit.js';
import { logger } from '../../utils/logger.js';
import { appUrls, generateActivationToken } from '../../utils/activationToken.js';
import { superAdminService } from '../super-admin/superAdmin.service.js';
import { sendTransactionalEmail } from '../notifications/email.service.js';
import {
  EMAIL_TYPES,
  accountActivationEmail,
  demoApprovedWelcomeEmail,
  demoRequestAcknowledgementEmail,
  demoRequestAdminAlertEmail,
  demoRequestRejectedEmail,
} from '../notifications/email.templates.js';
import type {
  ApproveDemoRequestInput,
  CreateDemoRequestInput,
  ListDemoRequestsQuery,
  RejectDemoRequestInput,
} from './demo.schema.js';

export const FREE_TRIAL_PLAN_CODE = 'FREE_TRIAL';
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');
  return base.length >= 3 ? base : `restaurant-${base || crypto.randomBytes(2).toString('hex')}`;
}

export function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

const demoRequestDetailInclude = {
  restaurant: { select: { id: true, publicId: true, name: true, slug: true, inviteSetupCompleted: true } },
  reviewedBy: { select: { id: true, displayName: true, email: true } },
  emailNotifications: {
    orderBy: { createdAt: 'desc' as const },
    take: 20,
    select: { id: true, type: true, recipient: true, status: true, createdAt: true, sentAt: true },
  },
} satisfies Prisma.DemoRequestInclude;

type DemoRequestWithDetails = Prisma.DemoRequestGetPayload<{ include: typeof demoRequestDetailInclude }>;

export function serializeDemoRequest(
  dr: Prisma.DemoRequestGetPayload<object> & Partial<DemoRequestWithDetails>
) {
  return {
    id: dr.id,
    referenceCode: dr.referenceCode,
    businessName: dr.businessName,
    ownerName: dr.ownerName,
    email: dr.email,
    phone: dr.phone,
    branchCount: dr.branchCount,
    restaurantType: dr.restaurantType,
    requirements: dr.requirements ?? null,
    status: dr.status,
    internalNotes: dr.internalNotes ?? null,
    decisionReason: dr.decisionReason ?? null,
    reviewedAt: dr.reviewedAt ? dr.reviewedAt.toISOString() : null,
    reviewedBy: dr.reviewedBy
      ? { id: dr.reviewedBy.id, displayName: dr.reviewedBy.displayName, email: dr.reviewedBy.email }
      : null,
    restaurant: dr.restaurant
      ? {
          id: dr.restaurant.id,
          publicId: dr.restaurant.publicId,
          name: dr.restaurant.name,
          slug: dr.restaurant.slug,
          activated: dr.restaurant.inviteSetupCompleted,
        }
      : null,
    emails: (dr.emailNotifications ?? []).map((n) => ({
      id: n.id,
      type: n.type,
      recipient: n.recipient,
      status: n.status,
      createdAt: n.createdAt.toISOString(),
      sentAt: n.sentAt ? n.sentAt.toISOString() : null,
    })),
    createdAt: dr.createdAt.toISOString(),
    updatedAt: dr.updatedAt.toISOString(),
  };
}

async function resolveSuperAdminRecipients(): Promise<string[]> {
  if (env.SUPER_ADMIN_NOTIFICATION_EMAIL_LIST.length > 0) {
    return env.SUPER_ADMIN_NOTIFICATION_EMAIL_LIST;
  }
  const admins = await prisma.user.findMany({
    where: { platformRole: PlatformRole.SUPER_ADMIN, status: 'ACTIVE' },
    select: { email: true },
    take: 10,
  });
  return admins.map((a) => a.email);
}

export class DemoRequestService {
  /**
   * Public: records a demo request (status PENDING) and notifies Super Admin + customer.
   * Never issues credentials.
   */
  async createDemoRequest(input: CreateDemoRequestInput) {
    // Honeypot tripped → respond like success without persisting anything.
    if (input.website && input.website.trim().length > 0) {
      logger.warn('Demo request honeypot triggered; submission discarded');
      return {
        referenceCode: `DR${String(Math.floor(10000 + Math.random() * 89999))}`,
        status: DemoRequestStatus.PENDING,
        createdAt: new Date().toISOString(),
      };
    }

    // Idempotency: a repeat submission for the same email + business within 24h returns the
    // existing pending request instead of creating duplicates (and re-spamming admins).
    const existing = await prisma.demoRequest.findFirst({
      where: {
        email: input.email,
        status: DemoRequestStatus.PENDING,
        businessName: { equals: input.businessName, mode: 'insensitive' },
        createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return {
        referenceCode: existing.referenceCode,
        status: existing.status,
        createdAt: existing.createdAt.toISOString(),
        duplicate: true,
      };
    }

    const demoRequest = await prisma.$transaction(async (tx) => {
      const created = await tx.demoRequest.create({
        data: {
          businessName: input.businessName,
          ownerName: input.ownerName,
          email: input.email,
          phone: input.phone,
          branchCount: input.branchCount,
          restaurantType: input.restaurantType,
          requirements: input.requirements ?? null,
          status: DemoRequestStatus.PENDING,
        },
      });
      await recordAuditLog(tx, {
        action: 'DEMO_REQUEST_SUBMITTED',
        entityType: 'DemoRequest',
        entityId: created.id,
        metadata: { referenceCode: created.referenceCode, restaurantType: created.restaurantType },
      });
      return created;
    });

    await this.dispatchSubmissionEmails(demoRequest);

    return {
      referenceCode: demoRequest.referenceCode,
      status: demoRequest.status,
      createdAt: demoRequest.createdAt.toISOString(),
    };
  }

  private async dispatchSubmissionEmails(dr: {
    id: string;
    referenceCode: string;
    businessName: string;
    ownerName: string;
    email: string;
    phone: string;
    branchCount: number;
    restaurantType: string;
    requirements: string | null;
  }) {
    try {
      const recipients = await resolveSuperAdminRecipients();
      const adminEmail = demoRequestAdminAlertEmail({
        ...dr,
        reviewUrl: appUrls.superAdminDemoRequests(dr.id),
      });
      await Promise.all([
        ...recipients.map((to) =>
          sendTransactionalEmail({
            type: EMAIL_TYPES.DEMO_REQUEST_ADMIN_ALERT,
            to,
            email: adminEmail,
            demoRequestId: dr.id,
            dedupeKey: `DEMO_ADMIN_ALERT:${dr.id}:${to}`,
          })
        ),
        sendTransactionalEmail({
          type: EMAIL_TYPES.DEMO_REQUEST_ACKNOWLEDGEMENT,
          to: dr.email,
          email: demoRequestAcknowledgementEmail({
            referenceCode: dr.referenceCode,
            ownerName: dr.ownerName,
            businessName: dr.businessName,
            websiteUrl: appUrls.home(),
          }),
          demoRequestId: dr.id,
          dedupeKey: `DEMO_ACK:${dr.id}`,
        }),
      ]);
    } catch (err) {
      logger.error({ demoRequestId: dr.id, err: err instanceof Error ? err.message : err }, 'Failed to dispatch demo request emails');
    }
  }

  async listDemoRequests(query: ListDemoRequestsQuery) {
    const search = query.search?.trim();
    const where: Prisma.DemoRequestWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { referenceCode: { contains: search, mode: 'insensitive' } },
              { businessName: { contains: search, mode: 'insensitive' } },
              { ownerName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search } },
            ],
          }
        : {}),
    };

    const [items, total, grouped] = await Promise.all([
      prisma.demoRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          restaurant: { select: { id: true, publicId: true, name: true, slug: true, inviteSetupCompleted: true } },
          reviewedBy: { select: { id: true, displayName: true, email: true } },
        },
      }),
      prisma.demoRequest.count({ where }),
      prisma.demoRequest.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const counts = { PENDING: 0, APPROVED: 0, REJECTED: 0, ALL: 0 };
    for (const g of grouped) {
      counts[g.status] = g._count._all;
      counts.ALL += g._count._all;
    }

    return {
      items: items.map((i) => serializeDemoRequest(i)),
      total,
      page: query.page,
      pageSize: query.pageSize,
      counts,
    };
  }

  async getDemoRequest(id: string) {
    const dr = await prisma.demoRequest.findFirst({
      where: { OR: [{ id }, { referenceCode: id.toUpperCase() }] },
      include: demoRequestDetailInclude,
    });
    if (!dr) throw new NotFoundError('Demo request not found');
    return serializeDemoRequest(dr);
  }

  async updateNotes(id: string, internalNotes: string, actorUserId: string) {
    const dr = await prisma.demoRequest.findUnique({ where: { id }, select: { id: true } });
    if (!dr) throw new NotFoundError('Demo request not found');
    await prisma.$transaction(async (tx) => {
      await tx.demoRequest.update({ where: { id }, data: { internalNotes: internalNotes || null } });
      await recordAuditLog(tx, {
        actorUserId,
        action: 'DEMO_REQUEST_NOTES_UPDATED',
        entityType: 'DemoRequest',
        entityId: id,
      });
    });
    return this.getDemoRequest(id);
  }

  async rejectDemoRequest(id: string, input: RejectDemoRequestInput, actorUserId: string) {
    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.demoRequest.updateMany({
        where: { id, status: DemoRequestStatus.PENDING },
        data: {
          status: DemoRequestStatus.REJECTED,
          decisionReason: input.reason || null,
          reviewedByUserId: actorUserId,
          reviewedAt: now,
          ...(input.internalNotes !== undefined ? { internalNotes: input.internalNotes || null } : {}),
        },
      });
      if (claimed.count !== 1) {
        const exists = await tx.demoRequest.findUnique({ where: { id }, select: { status: true } });
        if (!exists) throw new NotFoundError('Demo request not found');
        throw new ConflictError(`Demo request is already ${exists.status.toLowerCase()}`);
      }
      await recordAuditLog(tx, {
        actorUserId,
        action: 'DEMO_REQUEST_REJECTED',
        entityType: 'DemoRequest',
        entityId: id,
        metadata: { reason: input.reason ?? null, notifyCustomer: input.notifyCustomer },
      });
      return tx.demoRequest.findUniqueOrThrow({ where: { id } });
    });

    if (input.notifyCustomer) {
      await sendTransactionalEmail({
        type: EMAIL_TYPES.DEMO_REQUEST_REJECTED,
        to: updated.email,
        email: demoRequestRejectedEmail({
          ownerName: updated.ownerName,
          businessName: updated.businessName,
          referenceCode: updated.referenceCode,
          reason: input.reason,
          contactUrl: appUrls.contact(),
        }),
        demoRequestId: updated.id,
        dedupeKey: `DEMO_REJECTED:${updated.id}`,
      });
    }

    return this.getDemoRequest(id);
  }

  /**
   * Approves a PENDING demo request and provisions the tenant atomically:
   * tenant → restaurant (setup pending) → main branch → owner user (no usable password)
   * → OWNER membership → FREE_TRIAL subscription (TRIAL, +TRIAL_DURATION_DAYS) → default taxes.
   * Then emails a single-use, expiring activation link. No password is ever generated for email.
   */
  async approveDemoRequest(id: string, input: ApproveDemoRequestInput, actorUserId: string) {
    const demo = await prisma.demoRequest.findUnique({ where: { id } });
    if (!demo) throw new NotFoundError('Demo request not found');
    if (demo.status !== DemoRequestStatus.PENDING) {
      throw new ConflictError(`Demo request is already ${demo.status.toLowerCase()}`);
    }

    const ownerEmail = demo.email.toLowerCase().trim();
    const existingUser = await prisma.user.findUnique({ where: { email: ownerEmail }, select: { id: true } });
    if (existingUser) {
      throw new ConflictError(
        `An account already exists for ${ownerEmail}. Ask the customer to use a different email, or add them to an existing restaurant.`
      );
    }

    const restaurantName = input.restaurantName || demo.businessName;
    const slug = await this.resolveUniqueSlug(input.slug || slugifyBusinessName(restaurantName), Boolean(input.slug));
    const platformSettings = await superAdminService.getPlatformSettings();
    const defaultTaxRate = Number(platformSettings.defaultTaxRate ?? 5);
    const taxRules =
      platformSettings.defaultCurrencyCode === 'INR'
        ? [
            { name: 'CGST', rate: Number((defaultTaxRate / 2).toFixed(2)) },
            { name: 'SGST', rate: Number((defaultTaxRate / 2).toFixed(2)) },
          ]
        : [{ name: 'Tax', rate: Number(defaultTaxRate.toFixed(2)) }];

    // Owner never receives this password; it only fills the NOT NULL column until activation.
    const unusablePasswordHash = await hashPassword(crypto.randomBytes(32).toString('base64url'));
    const activation = generateActivationToken();
    const trialStartsAt = new Date();
    const trialEndsAt = addDays(trialStartsAt, env.TRIAL_DURATION_DAYS);

    let result;
    try {
      result = await prisma.$transaction(async (tx) => {
        // Atomic claim prevents two admins approving the same request concurrently.
        const claimed = await tx.demoRequest.updateMany({
          where: { id, status: DemoRequestStatus.PENDING },
          data: {
            status: DemoRequestStatus.APPROVED,
            reviewedByUserId: actorUserId,
            reviewedAt: trialStartsAt,
            decisionReason: null,
            ...(input.internalNotes !== undefined ? { internalNotes: input.internalNotes || null } : {}),
          },
        });
        if (claimed.count !== 1) {
          throw new ConflictError('Demo request was already processed by another administrator');
        }

        const trialPlan = await tx.subscriptionPlan.upsert({
          where: { code: FREE_TRIAL_PLAN_CODE },
          update: {},
          create: {
            name: 'Free Trial',
            code: FREE_TRIAL_PLAN_CODE,
            price: 0,
            annualPrice: 0,
            billingPeriod: 'MONTHLY',
            status: 'INTERNAL',
            featureConfig: { trial: true, trialDays: env.TRIAL_DURATION_DAYS, maxTables: 30, kdsAccess: true },
          },
        });

        const tenant = await tx.tenant.create({ data: { name: restaurantName } });

        const restaurant = await tx.restaurant.create({
          data: {
            tenantId: tenant.id,
            name: restaurantName,
            slug,
            businessType: demo.restaurantType,
            contactEmail: ownerEmail,
            contactPhone: demo.phone,
            ownerPhone: demo.phone,
            // Operational once the owner activates the account (see AuthService.acceptInvite).
            status: RestaurantStatus.INACTIVE,
            accountStatus: 'SETUP_PENDING',
            currencyCode: platformSettings.defaultCurrencyCode,
            currencySymbol: platformSettings.defaultCurrencySymbol,
            inviteToken: activation.storedToken,
            inviteTokenExpiresAt: activation.expiresAt,
            inviteSetupCompleted: false,
            mustChangePassword: false,
          },
        });

        const branch = await tx.branch.create({
          data: { restaurantId: restaurant.id, name: `${restaurantName} - Main Branch` },
        });

        const owner = await tx.user.create({
          data: {
            email: ownerEmail,
            passwordHash: unusablePasswordHash,
            displayName: demo.ownerName,
            platformRole: PlatformRole.RESTAURANT_USER,
          },
        });

        await tx.restaurantMembership.create({
          data: { restaurantId: restaurant.id, userId: owner.id, role: RestaurantRole.OWNER },
        });

        const subscription = await tx.restaurantSubscription.create({
          data: {
            restaurantId: restaurant.id,
            planId: trialPlan.id,
            status: SubscriptionStatus.TRIAL,
            billingCycle: 'MONTHLY',
            paymentStatus: 'TRIAL',
            startsAt: trialStartsAt,
            endsAt: trialEndsAt,
            nextBillingAt: trialEndsAt,
            autoRenew: false,
            paymentMethodLabel: 'Free Trial',
          },
        });

        await tx.taxRule.createMany({
          data: taxRules.map((rule) => ({
            restaurantId: restaurant.id,
            branchId: null,
            name: rule.name,
            rate: rule.rate,
            calculationType: TaxCalculationType.PERCENTAGE,
          })),
        });

        await tx.demoRequest.update({ where: { id }, data: { restaurantId: restaurant.id } });

        await recordAuditLog(tx, {
          actorUserId,
          restaurantId: restaurant.id,
          action: 'DEMO_REQUEST_APPROVED',
          entityType: 'DemoRequest',
          entityId: id,
          metadata: { referenceCode: demo.referenceCode, restaurantPublicId: restaurant.publicId },
        });
        await recordAuditLog(tx, {
          actorUserId,
          restaurantId: restaurant.id,
          action: 'RESTAURANT_CREATED',
          entityType: 'Restaurant',
          entityId: restaurant.id,
          metadata: {
            source: 'DEMO_REQUEST',
            demoReference: demo.referenceCode,
            name: restaurant.name,
            slug: restaurant.slug,
            planCode: FREE_TRIAL_PLAN_CODE,
            trialEndsAt: trialEndsAt.toISOString(),
            ownerEmail,
          },
        });

        return { restaurant, branch, owner, subscription };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('A restaurant or owner account with these details already exists. Try a different slug.');
      }
      throw err;
    }

    const activationUrl = appUrls.activateAccount(activation.rawToken);
    const mail = await sendTransactionalEmail({
      type: EMAIL_TYPES.DEMO_REQUEST_APPROVED,
      to: ownerEmail,
      email: demoApprovedWelcomeEmail({
        ownerName: demo.ownerName,
        restaurantName: result.restaurant.name,
        restaurantPublicId: result.restaurant.publicId,
        loginUrl: appUrls.login(),
        activationUrl,
        activationExpiresAt: activation.expiresAt,
        trialDays: env.TRIAL_DURATION_DAYS,
        trialEndsAt,
      }),
      restaurantId: result.restaurant.id,
      demoRequestId: id,
    });

    return {
      demoRequest: await this.getDemoRequest(id),
      restaurant: {
        id: result.restaurant.id,
        publicId: result.restaurant.publicId,
        name: result.restaurant.name,
        slug: result.restaurant.slug,
        branchId: result.branch.id,
      },
      owner: { email: result.owner.email, displayName: result.owner.displayName },
      trial: {
        status: result.subscription.status,
        planCode: FREE_TRIAL_PLAN_CODE,
        startsAt: trialStartsAt.toISOString(),
        endsAt: trialEndsAt.toISOString(),
        days: env.TRIAL_DURATION_DAYS,
      },
      activation: {
        emailStatus: mail.status,
        expiresAt: activation.expiresAt.toISOString(),
        // Only surfaced to the authenticated Super Admin when the email could not be delivered,
        // so onboarding can continue through another trusted channel.
        activationUrl: mail.delivered ? null : activationUrl,
      },
    };
  }

  /** Re-issues the activation link (invalidates the previous one) for an approved, not-yet-activated tenant. */
  async resendActivation(id: string, actorUserId: string) {
    const demo = await prisma.demoRequest.findUnique({
      where: { id },
      include: {
        restaurant: {
          include: {
            memberships: {
              where: { role: RestaurantRole.OWNER, status: 'ACTIVE' },
              take: 1,
              include: { user: { select: { email: true, displayName: true } } },
            },
          },
        },
      },
    });
    if (!demo) throw new NotFoundError('Demo request not found');
    if (demo.status !== DemoRequestStatus.APPROVED || !demo.restaurant) {
      throw new BadRequestError('Only approved demo requests with a provisioned restaurant can be re-sent an activation link');
    }
    if (demo.restaurant.inviteSetupCompleted) {
      throw new ConflictError('This account is already activated. The owner can sign in or use "Forgot password".');
    }
    const owner = demo.restaurant.memberships[0]?.user;
    if (!owner) throw new NotFoundError('Restaurant owner account not found');

    const activation = generateActivationToken();
    await prisma.$transaction(async (tx) => {
      await tx.restaurant.update({
        where: { id: demo.restaurant!.id },
        data: { inviteToken: activation.storedToken, inviteTokenExpiresAt: activation.expiresAt },
      });
      await recordAuditLog(tx, {
        actorUserId,
        restaurantId: demo.restaurant!.id,
        action: 'OWNER_ACTIVATION_LINK_REISSUED',
        entityType: 'Restaurant',
        entityId: demo.restaurant!.id,
        metadata: { demoReference: demo.referenceCode, expiresAt: activation.expiresAt.toISOString() },
      });
    });

    const activationUrl = appUrls.activateAccount(activation.rawToken);
    const mail = await sendTransactionalEmail({
      type: EMAIL_TYPES.ACCOUNT_ACTIVATION,
      to: owner.email,
      email: accountActivationEmail({
        ownerName: owner.displayName,
        restaurantName: demo.restaurant.name,
        activationUrl,
        activationExpiresAt: activation.expiresAt,
      }),
      restaurantId: demo.restaurant.id,
      demoRequestId: demo.id,
    });

    return {
      emailStatus: mail.status,
      expiresAt: activation.expiresAt.toISOString(),
      activationUrl: mail.delivered ? null : activationUrl,
    };
  }

  private async resolveUniqueSlug(base: string, explicit: boolean): Promise<string> {
    const taken = await prisma.restaurant.findMany({
      where: { slug: { startsWith: base } },
      select: { slug: true },
    });
    const takenSet = new Set(taken.map((t) => t.slug));
    if (!takenSet.has(base)) return base;
    if (explicit) throw new ConflictError(`Restaurant slug "${base}" is already in use`);
    for (let i = 2; i < 1000; i += 1) {
      const candidate = `${base}-${i}`;
      if (!takenSet.has(candidate)) return candidate;
    }
    return `${base}-${crypto.randomBytes(3).toString('hex')}`;
  }
}

export const demoRequestService = new DemoRequestService();
