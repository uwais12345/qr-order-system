import { Request, Response, NextFunction } from 'express';
import { MerchantOnboardingStatus, OtpPurpose } from '@prisma/client';
import { guestSessionService } from './guestSession.service.js';
import { cartService } from './cart.service.js';
import { checkoutService } from './checkout.service.js';
import { otpService } from '../otp/otp.service.js';
import { evaluateGuestPaymentMethods } from '../payment/paymentValidation.service.js';

export async function getPublicDemoQrsHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const result = await guestSessionService.getPublicDemoQrs();
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function createGuestSessionHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await guestSessionService.createSessionFromQr(req.body);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function getGuestPaymentMethodsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const gs = req.guestSession!;
    const availability = evaluateGuestPaymentMethods({
      payAtRestaurantEnabled: gs.payAtRestaurantEnabled,
      paymentConfig: gs.paymentConfig
        ? {
            onboardingStatus: gs.paymentConfig.onboardingStatus as MerchantOnboardingStatus,
            linkedAccountId: gs.paymentConfig.linkedAccountId,
            onlinePaymentEnabled: gs.paymentConfig.onlinePaymentEnabled,
            platformSuspended: gs.paymentConfig.platformSuspended,
            suspensionReason: gs.paymentConfig.suspensionReason,
          }
        : null,
    });
    res.json({
      success: true,
      data: {
        restaurantId: gs.restaurantId,
        ...availability,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getGuestMenuHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const menu = await guestSessionService.getGuestMenu(req.guestSession!);
    res.json({ success: true, data: menu });
  } catch (error) {
    next(error);
  }
}

export async function getCartHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const cart = await cartService.getCartSummary(req.guestSession!);
    res.json({ success: true, data: cart });
  } catch (error) {
    next(error);
  }
}

export async function addCartItemHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const cart = await cartService.addItem(req.guestSession!, req.body);
    res.status(201).json({ success: true, data: cart });
  } catch (error) {
    next(error);
  }
}

export async function updateCartItemHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const cart = await cartService.updateItem(
      req.guestSession!,
      req.params.cartItemId,
      req.body
    );
    res.json({ success: true, data: cart });
  } catch (error) {
    next(error);
  }
}

export async function removeCartItemHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const cart = await cartService.removeItem(req.guestSession!, req.params.cartItemId);
    res.json({ success: true, data: cart });
  } catch (error) {
    next(error);
  }
}

export async function clearCartHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const cart = await cartService.clearCart(req.guestSession!);
    res.json({ success: true, data: cart });
  } catch (error) {
    next(error);
  }
}

export async function placeOrderHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await checkoutService.placeOrder(req.guestSession!, req.body);
    res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function listGuestOrdersHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const orders = await checkoutService.listGuestOrders(req.guestSession!.id);
    res.json({ success: true, data: orders });
  } catch (error) {
    next(error);
  }
}

export async function getGuestOrderHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const order = await checkoutService.getGuestOrderById(
      req.guestSession!.id,
      req.params.orderId
    );
    res.json({ success: true, data: order });
  } catch (error) {
    next(error);
  }
}

export async function sendGuestOtpHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await otpService.issueChallenge({
      purpose: OtpPurpose.CUSTOMER_PHONE_CHECKOUT,
      channel: 'SMS',
      rawTarget: req.body.phone,
      guestSessionId: req.guestSession!.id,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function verifyGuestOtpHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await otpService.verifyChallenge({
      purpose: OtpPurpose.CUSTOMER_PHONE_CHECKOUT,
      rawTarget: req.body.phone,
      code: req.body.code,
      guestSessionId: req.guestSession!.id,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}
