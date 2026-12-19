import { Request, Response, NextFunction } from 'express';
import { PlatformRole } from '@prisma/client';
import { BadRequestError } from '../../utils/errors.js';
import { billingService } from './billing.service.js';

export async function getAdminBillingOverviewHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.getAdminOverview(req.query as any);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getAdminGatewayConfigHandler(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.getGatewayStatus();
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function updateAdminGatewayConfigHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.updateGatewayConfig(req.body, req.user!.id);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function verifyAdminGatewayHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.verifyGatewayConnection(req.user!.id);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function recordManualPaymentHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.recordManualPayment(req.body, req.user!.id);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function suspendOrReactivateSubscriptionHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.suspendOrReactivateSubscription(
      req.params.restaurantId,
      req.body,
      req.user!.id
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getAdminInvoiceHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.getInvoiceByNumber(req.params.invoiceNumber, {
      platformRole: PlatformRole.SUPER_ADMIN,
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getTenantBillingSummaryHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.getTenantBillingSummary(req.tenantContext!.restaurantId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function createTenantSubscriptionOrderHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.createSubscriptionCheckoutOrder(
      req.tenantContext!.restaurantId,
      req.body,
      req.user!.id
    );
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function verifyTenantSubscriptionPaymentHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.verifySubscriptionCheckoutPayment(
      req.tenantContext!.restaurantId,
      req.body,
      req.user!.id
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function recordTenantSubscriptionFailureHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.recordCheckoutFailure(
      req.tenantContext!.restaurantId,
      req.body,
      req.user!.id
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function cancelOrResumeTenantSubscriptionHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.cancelOrResumeSubscription(
      req.tenantContext!.restaurantId,
      req.body,
      req.user!.id
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getTenantInvoiceHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.getInvoiceByNumber(req.params.invoiceNumber, {
      platformRole: req.user!.platformRole,
      tenantRestaurantId: req.tenantContext!.restaurantId,
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function createTenantRecurringSubscriptionHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.createRecurringSubscription(
      req.tenantContext!.restaurantId,
      req.body,
      req.user!.id
    );
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function verifyTenantSubscriptionMandateHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.verifySubscriptionMandate(
      req.tenantContext!.restaurantId,
      req.body,
      req.user!.id
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getTenantSubscriptionStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await billingService.getRecurringSubscriptionStatus(
      req.tenantContext!.restaurantId,
      req.params.subscriptionId
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function billingRazorpayWebhookHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!Buffer.isBuffer(req.body)) {
      throw new BadRequestError('Webhook requires raw application/json payload');
    }
    const signatureHeader = req.headers['x-razorpay-signature'];
    const eventIdHeader = req.headers['x-razorpay-event-id'];
    if (typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
      throw new BadRequestError('Missing x-razorpay-signature header');
    }
    const data = await billingService.processSubscriptionWebhook(
      req.body,
      signatureHeader,
      typeof eventIdHeader === 'string' ? eventIdHeader : undefined
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}
