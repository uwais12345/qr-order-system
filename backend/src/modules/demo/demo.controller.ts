import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { demoRequestService } from './demo.service.js';
import { RESTAURANT_TYPES, type ListDemoRequestsQuery } from './demo.schema.js';

export async function createDemoRequestHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await demoRequestService.createDemoRequest(req.body);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

/** Public marketing catalogue: self-service plans only (internal plans such as FREE_TRIAL are excluded). */
export async function listPublicPlansHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const plans = await prisma.subscriptionPlan.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { price: 'asc' },
      select: { code: true, name: true, price: true, annualPrice: true, billingPeriod: true, featureConfig: true },
    });
    // Prices are edited live by the Super Admin; always revalidate so changes show immediately.
    res.set('Cache-Control', 'no-cache');
    res.json({
      success: true,
      data: {
        trialDays: env.TRIAL_DURATION_DAYS,
        currency: 'INR',
        restaurantTypes: RESTAURANT_TYPES,
        plans: plans.map((p) => {
          const isAnnual = p.billingPeriod.toUpperCase() === 'ANNUAL';
          const price = Number(p.price);
          const monthlyPriceInr = isAnnual ? Math.round(price / 12) : price;
          const annualPriceInr = p.annualPrice != null ? Number(p.annualPrice) : isAnnual ? price : price * 10;
          return {
            code: p.code,
            name: p.name,
            monthlyPriceInr,
            annualPriceInr,
            featureConfig: p.featureConfig ?? {},
          };
        }),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function listDemoRequestsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await demoRequestService.listDemoRequests(req.query as unknown as ListDemoRequestsQuery);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getDemoRequestHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await demoRequestService.getDemoRequest(req.params.demoRequestId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function updateDemoRequestNotesHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await demoRequestService.updateNotes(
      req.params.demoRequestId,
      req.body.internalNotes,
      req.user!.id
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function approveDemoRequestHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await demoRequestService.approveDemoRequest(req.params.demoRequestId, req.body, req.user!.id);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function rejectDemoRequestHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await demoRequestService.rejectDemoRequest(req.params.demoRequestId, req.body, req.user!.id);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function resendActivationHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await demoRequestService.resendActivation(req.params.demoRequestId, req.user!.id);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
}
