import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { enquirySchema, submitEnquiry } from './enquiry.service.js';

export const enquiryRouter = Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 8, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { success: false, error: { message: 'Please wait before trying again.', statusCode: 429 } },
});
enquiryRouter.post('/', limiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.is('application/json')) {
    res.status(415).json({ success: false, error: { message: 'JSON required', statusCode: 415 } });
    return;
  }
  const parsed = enquirySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: { message: 'Please check your enquiry details.', statusCode: 400 } });
    return;
  }
  try {
    const result = await submitEnquiry(parsed.data);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    const { AppError } = await import('../../utils/errors.js');
    const status = error instanceof AppError ? error.statusCode : 503;
    res.status(status).json({ success: false, error: {
      message: status === 400 ? 'Selected plan is unavailable.' : status === 409 ? 'Request identifier already used.' : 'Unable to submit enquiry. Please try again later.',
      statusCode: status,
    } });
  }
});
