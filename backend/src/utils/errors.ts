export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad Request', details?: unknown) {
    super(message, 400, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized access') {
    super(message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden: insufficient permissions') {
    super(message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict or duplicate entry', details?: unknown) {
    super(message, 409, details);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests. Please wait before trying again.', details?: unknown) {
    super(message, 429, details);
  }
}

export class SubscriptionInactiveError extends AppError {
  constructor(
    message = 'Restaurant subscription is inactive or expired. Ordering is restricted.',
    details?: unknown
  ) {
    super(message, 402, details);
  }
}
