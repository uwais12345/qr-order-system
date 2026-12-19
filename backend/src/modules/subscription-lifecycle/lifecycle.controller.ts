import { Request, Response, NextFunction } from 'express';
import { subscriptionLifecycleService } from './lifecycle.service.js';

/** GET /restaurants/:restaurantId/subscription-access — tenant-scoped by requireTenant. */
export async function getSubscriptionAccessHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await subscriptionLifecycleService.getAccessState(req.tenantContext!.restaurantId);
    res.json({
      success: true,
      data: { ...data, canManageBilling: req.tenantContext!.userRole !== 'KITCHEN' },
    });
  } catch (error) {
    next(error);
  }
}
