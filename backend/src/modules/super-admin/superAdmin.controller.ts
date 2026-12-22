import { Request, Response, NextFunction } from 'express';
import { OtpPurpose, RestaurantStatus } from '@prisma/client';
import { superAdminService } from './superAdmin.service.js';
import { otpService } from '../otp/otp.service.js';
import { paymentConfigurationService } from '../payment/paymentConfig.service.js';
import { mediaService } from '../media/media.service.js';
import { serializeSuperAdminPaymentStatus } from './superAdmin.serializer.js';
import { PUBLIC_RESTAURANT_ID_REGEX } from './superAdmin.schema.js';

export async function getDashboardHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const metrics = await superAdminService.getDashboardMetrics();
    res.json({ success: true, data: metrics });
  } catch (error) {
    next(error);
  }
}

export async function listRestaurantsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { status, search } = req.query as { status?: RestaurantStatus; search?: string };
    const restaurants = await superAdminService.listRestaurants({ status, search });
    res.json({ success: true, data: restaurants });
  } catch (error) {
    next(error);
  }
}

export async function getRestaurantHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const restaurant = await superAdminService.getRestaurantById(req.params.restaurantId);
    res.json({ success: true, data: restaurant });
  } catch (error) {
    next(error);
  }
}

export async function createRestaurantHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await superAdminService.createRestaurant(req.body, req.user!.id);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function updateRestaurantHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await superAdminService.updateRestaurant(
      req.params.restaurantId,
      req.body,
      req.user!.id
    );
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function listPlansHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const plans = await superAdminService.listPlans();
    res.json({ success: true, data: plans });
  } catch (error) {
    next(error);
  }
}

export async function createPlanHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const plan = await superAdminService.createPlan(req.body, req.user!.id);
    res.status(201).json({ success: true, data: plan });
  } catch (error) {
    next(error);
  }
}

export async function updatePlanHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const plan = await superAdminService.updatePlan(req.params.planId, req.body, req.user!.id);
    res.json({ success: true, data: plan });
  } catch (error) {
    next(error);
  }
}

export async function deletePlanHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await superAdminService.deletePlan(req.params.planId, req.user!.id);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function assignSubscriptionHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const sub = await superAdminService.assignSubscription(
      req.params.restaurantId,
      req.body,
      req.user!.id
    );
    res.status(201).json({ success: true, data: sub });
  } catch (error) {
    next(error);
  }
}

export async function listAuditLogsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const query = req.query as unknown as { restaurantId?: string; limit: number; offset: number };
    const logs = await superAdminService.listAuditLogs(query);
    res.json({ success: true, data: logs });
  } catch (error) {
    next(error);
  }
}

export async function sendOnboardingEmailOtpHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await otpService.issueChallenge({
      purpose: OtpPurpose.OWNER_ONBOARDING_EMAIL,
      channel: 'EMAIL',
      rawTarget: req.body.email,
      userId: req.user?.id,
      subject: 'Buffet QR Owner Onboarding Email Verification',
    });
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function verifyOnboardingEmailOtpHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await otpService.verifyChallenge({
      purpose: OtpPurpose.OWNER_ONBOARDING_EMAIL,
      rawTarget: req.body.email,
      code: req.body.code,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function listSuperAdminPaymentStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const [rows, publicIdMap] = await Promise.all([
      paymentConfigurationService.listSuperAdminPaymentStatuses(req.query as any),
      superAdminService.getPublicIdMapByInternalIds(),
    ]);
    const data = rows.map((row) =>
      serializeSuperAdminPaymentStatus(
        row,
        publicIdMap.get(row.restaurantId) ?? row.restaurantId
      )
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getSuperAdminRestaurantPaymentStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const internalId = await superAdminService.resolveRestaurantId(req.params.restaurantId);
    const data = await paymentConfigurationService.getRestaurantPaymentSettings(internalId);
    const publicIdMap = await superAdminService.getPublicIdMapByInternalIds();
    const publicId = PUBLIC_RESTAURANT_ID_REGEX.test(req.params.restaurantId)
      ? req.params.restaurantId.trim().toUpperCase()
      : publicIdMap.get(internalId) ?? data.restaurantId;
    res.json({ success: true, data: serializeSuperAdminPaymentStatus(data, publicId) });
  } catch (error) {
    next(error);
  }
}

export async function updateSuperAdminPaymentAccessHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const internalId = await superAdminService.resolveRestaurantId(req.params.restaurantId);
    const data = await paymentConfigurationService.updatePlatformPaymentAccess(
      internalId,
      req.body,
      req.user!.id
    );
    const publicId = PUBLIC_RESTAURANT_ID_REGEX.test(req.params.restaurantId)
      ? req.params.restaurantId.trim().toUpperCase()
      : (await superAdminService.getPublicIdMapByInternalIds()).get(internalId) ?? data.restaurantId;
    res.json({ success: true, data: serializeSuperAdminPaymentStatus(data, publicId) });
  } catch (error) {
    next(error);
  }
}

export async function signSuperAdminMediaUploadHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { purpose, restaurantId } = req.body as {
      purpose: 'restaurant-logo' | 'menu-item';
      restaurantId?: string;
    };
    let folderScope = 'onboarding-drafts';
    if (restaurantId) {
      const identity = await superAdminService.resolveRestaurantIdentity(restaurantId);
      folderScope = identity.publicId;
    }
    const result = mediaService.createSignedUploadParams(folderScope, { purpose });
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function getPlatformSettingsHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const settings = await superAdminService.getPlatformSettings();
    res.json({ success: true, data: settings });
  } catch (error) {
    next(error);
  }
}

export async function updatePlatformSettingsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const settings = await superAdminService.updatePlatformSettings(req.body, req.user!.id);
    res.json({ success: true, data: settings });
  } catch (error) {
    next(error);
  }
}
