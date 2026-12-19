import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';

function sanitizePrismaUniqueMessage(metaTarget: unknown): string {
  const fields = Array.isArray(metaTarget) ? metaTarget.map((f) => String(f).toLowerCase()) : [];
  if (fields.some((f) => f.includes('email'))) {
    return 'An account with this email address already exists.';
  }
  if (fields.some((f) => f.includes('slug'))) {
    return 'A restaurant with this URL identifier already exists.';
  }
  if (fields.some((f) => f.includes('public_id') || f.includes('publicid'))) {
    return 'Restaurant identifier conflict occurred; please try again.';
  }
  return 'A record with these details already exists.';
}

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  // 1. Known AppError
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        message: err.message,
        statusCode: err.statusCode,
        details: err.details,
      },
    });
    return;
  }

  // 1b. Body-parser errors (malformed JSON / payload too large)
  const httpErr = err as Error & { status?: number; statusCode?: number; type?: string };
  if (httpErr.type === 'entity.parse.failed' || (err instanceof SyntaxError && httpErr.status === 400)) {
    res.status(400).json({
      success: false,
      error: {
        message: 'Invalid JSON payload',
        statusCode: 400,
      },
    });
    return;
  }

  if (httpErr.type === 'entity.too.large' || httpErr.status === 413) {
    res.status(413).json({
      success: false,
      error: {
        message: 'Request payload too large',
        statusCode: 413,
      },
    });
    return;
  }

  // 2. Zod Validation Error
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        message: 'Validation failed',
        statusCode: 400,
        issues: err.errors.map((e) => ({
          path: e.path.join('.'),
          message: e.message,
        })),
      },
    });
    return;
  }

  // 3. Prisma Known Request Errors
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({
        success: false,
        error: {
          message: sanitizePrismaUniqueMessage(err.meta?.target),
          statusCode: 409,
        },
      });
      return;
    }

    if (err.code === 'P2003') {
      res.status(409).json({
        success: false,
        error: {
          message: 'Operation blocked because this record is referenced by active data.',
          statusCode: 409,
        },
      });
      return;
    }

    if (err.code === 'P2025') {
      res.status(404).json({
        success: false,
        error: {
          message: 'Requested record was not found.',
          statusCode: 404,
        },
      });
      return;
    }

    if (err.code === 'P2034') {
      res.status(409).json({
        success: false,
        error: {
          message: 'Concurrent update conflict occurred; please retry.',
          statusCode: 409,
        },
      });
      return;
    }

    logger.error({ err }, 'Unhandled Prisma request error');
    res.status(500).json({
      success: false,
      error: {
        message: 'A database processing error occurred. Please try again.',
        statusCode: 500,
      },
    });
    return;
  }

  // 3b. Prisma Initialization / Validation Errors
  if (err instanceof Prisma.PrismaClientValidationError) {
    logger.warn({ err }, 'Prisma validation error');
    res.status(400).json({
      success: false,
      error: {
        message: 'Invalid request parameters provided.',
        statusCode: 400,
      },
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    logger.error({ err }, 'Database connection error');
    res.status(503).json({
      success: false,
      error: {
        message: 'Database service is temporarily unavailable. Please try again shortly.',
        statusCode: 503,
      },
    });
    return;
  }

  // 4. Unhandled / Unexpected Errors (never expose raw internals or stack traces)
  logger.error({ err }, 'Unhandled application exception');

  res.status(500).json({
    success: false,
    error: {
      message: env.NODE_ENV === 'production' ? 'Internal server error' : 'Internal server error',
      statusCode: 500,
    },
  });
}
