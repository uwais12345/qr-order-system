import { Request, Response, NextFunction } from 'express';
import { mediaService } from './media.service.js';

export function signMediaUploadHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = mediaService.createSignedUploadParams(
      req.tenantContext!.restaurantId,
      req.body
    );
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}
