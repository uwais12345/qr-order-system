import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const PLACEHOLDER_MARKERS = [
  'your-super-secret',
  'replace_me',
  'placeholder',
  'changeme',
  'default_pepper_secret',
  'default_guest_secret',
  'serveqr_prod_access_secret',
  'serveqr_prod_refresh_secret',
  'serveqr_prod_qr_pepper',
  'serveqr_prod_guest_secret',
];

const WEAK_DB_PASSWORDS = new Set([
  '',
  'postgres',
  'password',
  'admin',
  'root',
  '123456',
  '12345678',
  'changeme',
  'placeholder',
  'replace_me',
]);

export function hasSufficientEntropy(value: string, minUniqueChars = 10): boolean {
  return new Set(value).size >= minUniqueChars;
}

export function containsPlaceholderMarker(value: string): boolean {
  const trimmed = value.trim();
  if (/\*{3,}/.test(trimmed)) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  return PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker));
}

export function parseAllowedOrigins(rawOrigin: string): string[] {
  return rawOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function parseDemoQrSlugs(rawSlugs: string): string[] {
  return Array.from(
    new Set(
      rawSlugs
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

const envSchema = z
  .object({
    PORT: z
      .string()
      .default('5000')
      .transform((v) => parseInt(v, 10)),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    API_PREFIX: z.string().default('/api/v1'),
    CLIENT_ORIGIN: z.string().default('http://localhost:3000'),
    ENFORCE_HTTPS: z.enum(['true', 'false']).optional(),
    ALLOW_INSECURE_LOCAL_DB: z.enum(['true', 'false']).optional(),

    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

    JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
    JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

    QR_TOKEN_PEPPER: z.string().default('serveqr_default_pepper_secret'),
    GUEST_TOKEN_SECRET: z.string().default('serveqr_default_guest_secret'),

    RAZORPAY_KEY_ID: z.string().optional().default('rzp_test_placeholder'),
    RAZORPAY_KEY_SECRET: z.string().optional().default('placeholder_secret'),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional().default('placeholder_webhook_secret'),
    RAZORPAY_SUBSCRIPTION_KEY_ID: z.string().trim().optional().default(''),
    RAZORPAY_SUBSCRIPTION_KEY_SECRET: z.string().trim().optional().default(''),
    RAZORPAY_SUBSCRIPTION_WEBHOOK_SECRET: z.string().trim().optional().default(''),

    CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),
    CLOUDINARY_API_KEY: z.string().trim().optional().default(''),
    CLOUDINARY_API_SECRET: z.string().trim().optional().default(''),

    OTP_PEPPER: z.string().trim().optional().default(''),
    REQUIRE_ONBOARDING_EMAIL_OTP: z.enum(['true', 'false']).optional().default('false'),
    TWILIO_ACCOUNT_SID: z.string().trim().optional().default(''),
    TWILIO_AUTH_TOKEN: z.string().trim().optional().default(''),
    TWILIO_FROM_NUMBER: z.string().trim().optional().default(''),
    RESEND_API_KEY: z.string().trim().optional().default(''),
    OTP_EMAIL_FROM: z.string().trim().optional().default('ServeQR <noreply@serveqr.app>'),
    ENABLE_PUBLIC_DEMO_QRS: z.enum(['true', 'false']).optional().default('false'),
    DEMO_QR_SLUGS: z.string().trim().optional().default('abc-restaurant'),
    ENABLE_CUSTOMER_ONLINE_PAYMENTS: z.enum(['true', 'false']).optional().default('false'),
  })
  .transform((data) => ({
    ...data,
    ALLOWED_ORIGINS: parseAllowedOrigins(data.CLIENT_ORIGIN),
    IS_PUBLIC_DEMO_QRS_ENABLED: data.ENABLE_PUBLIC_DEMO_QRS === 'true',
    IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED: data.ENABLE_CUSTOMER_ONLINE_PAYMENTS === 'true',
    ALLOWED_DEMO_QR_SLUGS: parseDemoQrSlugs(data.DEMO_QR_SLUGS),
    IS_HTTPS_ENFORCED:
      data.ENFORCE_HTTPS !== undefined
        ? data.ENFORCE_HTTPS === 'true'
        : data.NODE_ENV === 'production',
    IS_CLOUDINARY_CONFIGURED: Boolean(
      data.CLOUDINARY_CLOUD_NAME && data.CLOUDINARY_API_KEY && data.CLOUDINARY_API_SECRET
    ),
    EFFECTIVE_OTP_PEPPER: data.OTP_PEPPER || data.QR_TOKEN_PEPPER,
    IS_SMS_OTP_CONFIGURED: Boolean(
      data.TWILIO_ACCOUNT_SID && data.TWILIO_AUTH_TOKEN && data.TWILIO_FROM_NUMBER
    ),
    IS_EMAIL_OTP_CONFIGURED: Boolean(data.RESEND_API_KEY && data.OTP_EMAIL_FROM),
  }))
  .superRefine((data, ctx) => {
    // CORS origin hygiene applies across all environments
    if (data.ALLOWED_ORIGINS.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLIENT_ORIGIN'],
        message: 'CLIENT_ORIGIN must contain at least one explicit origin',
      });
    }
    for (const origin of data.ALLOWED_ORIGINS) {
      if (origin === '*' || origin.includes('*')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CLIENT_ORIGIN'],
          message: 'CLIENT_ORIGIN cannot use wildcard (*) when credentials are enabled',
        });
        continue;
      }
      try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['CLIENT_ORIGIN'],
            message: `CLIENT_ORIGIN entry must use http or https protocol`,
          });
        }
        if (
          data.NODE_ENV === 'production' &&
          parsed.protocol !== 'https:' &&
          parsed.hostname !== 'localhost' &&
          parsed.hostname !== '127.0.0.1'
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['CLIENT_ORIGIN'],
            message: 'Production CLIENT_ORIGIN entries must use https://',
          });
        }
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CLIENT_ORIGIN'],
          message: 'CLIENT_ORIGIN contains an invalid URL origin',
        });
      }
    }

    const cloudinaryValues = [
      data.CLOUDINARY_CLOUD_NAME,
      data.CLOUDINARY_API_KEY,
      data.CLOUDINARY_API_SECRET,
    ];
    const setCloudinaryCount = cloudinaryValues.filter(Boolean).length;
    if (setCloudinaryCount > 0 && setCloudinaryCount < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLOUDINARY_CLOUD_NAME'],
        message:
          'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET must all be configured together',
      });
    }

    const twilioSetCount = [
      data.TWILIO_ACCOUNT_SID,
      data.TWILIO_AUTH_TOKEN,
      data.TWILIO_FROM_NUMBER,
    ].filter(Boolean).length;
    if (twilioSetCount > 0 && twilioSetCount < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TWILIO_ACCOUNT_SID'],
        message:
          'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER must all be set together',
      });
    }

    if (data.IS_PUBLIC_DEMO_QRS_ENABLED && data.ALLOWED_DEMO_QR_SLUGS.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DEMO_QR_SLUGS'],
        message:
          'DEMO_QR_SLUGS must contain at least one explicit demo restaurant slug when ENABLE_PUBLIC_DEMO_QRS=true',
      });
    }

    const subRzpSetCount = [
      data.RAZORPAY_SUBSCRIPTION_KEY_ID,
      data.RAZORPAY_SUBSCRIPTION_KEY_SECRET,
    ].filter(Boolean).length;
    if (subRzpSetCount === 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RAZORPAY_SUBSCRIPTION_KEY_ID'],
        message:
          'RAZORPAY_SUBSCRIPTION_KEY_ID and RAZORPAY_SUBSCRIPTION_KEY_SECRET must both be set together',
      });
    }

    if (data.NODE_ENV !== 'production') return;

    if (data.RAZORPAY_SUBSCRIPTION_KEY_ID && data.RAZORPAY_SUBSCRIPTION_KEY_SECRET) {
      if (
        containsPlaceholderMarker(data.RAZORPAY_SUBSCRIPTION_KEY_ID) ||
        (!data.RAZORPAY_SUBSCRIPTION_KEY_ID.startsWith('rzp_live_') &&
          !data.RAZORPAY_SUBSCRIPTION_KEY_ID.startsWith('rzp_test_'))
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RAZORPAY_SUBSCRIPTION_KEY_ID'],
          message:
            'RAZORPAY_SUBSCRIPTION_KEY_ID must be a valid non-placeholder Razorpay key in production',
        });
      }
      if (
        data.RAZORPAY_SUBSCRIPTION_KEY_SECRET.length < 16 ||
        containsPlaceholderMarker(data.RAZORPAY_SUBSCRIPTION_KEY_SECRET) ||
        !hasSufficientEntropy(data.RAZORPAY_SUBSCRIPTION_KEY_SECRET, 8)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RAZORPAY_SUBSCRIPTION_KEY_SECRET'],
          message:
            'RAZORPAY_SUBSCRIPTION_KEY_SECRET must be a valid non-placeholder secret in production',
        });
      }
    }

    if (
      data.OTP_PEPPER &&
      (data.OTP_PEPPER.length < 24 ||
        containsPlaceholderMarker(data.OTP_PEPPER) ||
        !hasSufficientEntropy(data.OTP_PEPPER, 8))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['OTP_PEPPER'],
        message:
          'OTP_PEPPER must be a non-placeholder high-entropy secret (>= 24 chars, >= 8 unique chars) in production',
      });
    }

    if (
      data.IS_CLOUDINARY_CONFIGURED &&
      (containsPlaceholderMarker(data.CLOUDINARY_CLOUD_NAME) ||
        containsPlaceholderMarker(data.CLOUDINARY_API_SECRET))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLOUDINARY_API_SECRET'],
        message: 'Production Cloudinary credentials cannot use placeholder values',
      });
    }

    // 1. High-entropy secret checks (never echo raw secret values in issues)
    const secretChecks: {
      key: keyof typeof data;
      minLength: number;
      minUnique: number;
    }[] = [
      { key: 'JWT_ACCESS_SECRET', minLength: 32, minUnique: 10 },
      { key: 'JWT_REFRESH_SECRET', minLength: 32, minUnique: 10 },
      { key: 'QR_TOKEN_PEPPER', minLength: 24, minUnique: 8 },
      { key: 'GUEST_TOKEN_SECRET', minLength: 24, minUnique: 8 },
      { key: 'RAZORPAY_KEY_SECRET', minLength: 16, minUnique: 8 },
      { key: 'RAZORPAY_WEBHOOK_SECRET', minLength: 16, minUnique: 8 },
    ];

    for (const { key, minLength, minUnique } of secretChecks) {
      const val = String(data[key] ?? '');
      if (
        !val ||
        val.length < minLength ||
        containsPlaceholderMarker(val) ||
        !hasSufficientEntropy(val, minUnique)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${String(key)} must be a non-placeholder high-entropy secret (>= ${minLength} chars, >= ${minUnique} unique chars) in production`,
        });
      }
    }

    if (data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET in production',
      });
    }

    if (data.QR_TOKEN_PEPPER === data.GUEST_TOKEN_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GUEST_TOKEN_SECRET'],
        message: 'GUEST_TOKEN_SECRET must differ from QR_TOKEN_PEPPER in production',
      });
    }

    // 2. Razorpay Key ID validation in production
    const rzpKeyId = String(data.RAZORPAY_KEY_ID ?? '');
    if (
      !rzpKeyId ||
      rzpKeyId.length < 14 ||
      containsPlaceholderMarker(rzpKeyId) ||
      (!rzpKeyId.startsWith('rzp_live_') && !rzpKeyId.startsWith('rzp_test_'))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RAZORPAY_KEY_ID'],
        message:
          'RAZORPAY_KEY_ID must be a valid non-placeholder Razorpay key (rzp_live_* or staging rzp_test_*) in production',
      });
    }

    // 3. Database credential & transport security in production
    try {
      const dbUrl = new URL(data.DATABASE_URL);
      const decodedPass = decodeURIComponent(dbUrl.password || '');
      if (!dbUrl.username || WEAK_DB_PASSWORDS.has(decodedPass.toLowerCase()) || decodedPass.length < 12) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message:
            'DATABASE_URL must use non-default strong credentials (>= 12 chars) in production',
        });
      }
      const isLocalHost =
        dbUrl.hostname === 'localhost' ||
        dbUrl.hostname === '127.0.0.1' ||
        dbUrl.hostname === 'postgres';
      const sslMode = dbUrl.searchParams.get('sslmode')?.toLowerCase();
      const hasStrongSsl = sslMode === 'require' || sslMode === 'verify-ca' || sslMode === 'verify-full';
      if (!hasStrongSsl && !(isLocalHost && data.ALLOW_INSECURE_LOCAL_DB === 'true')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message:
            'DATABASE_URL must enable sslmode=require (or verify-ca/verify-full) in production',
        });
      }
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL must be a valid PostgreSQL connection URI',
      });
    }
  });

export function parseAndValidateEnv(rawEnv: NodeJS.ProcessEnv = process.env) {
  return envSchema.safeParse(rawEnv);
}

export function assertSingleNodeRuntime(rawEnv: NodeJS.ProcessEnv = process.env): void {
  const webConcurrency = Number(rawEnv.WEB_CONCURRENCY || '1');
  const nodeAppInstance = rawEnv.NODE_APP_INSTANCE;
  const replicas = Number(rawEnv.REPLICAS || rawEnv.INSTANCE_COUNT || '1');

  const isClusterWorker =
    (Number.isFinite(webConcurrency) && webConcurrency > 1) ||
    (nodeAppInstance !== undefined && nodeAppInstance !== '' && nodeAppInstance !== '0') ||
    (Number.isFinite(replicas) && replicas > 1);

  if (isClusterWorker) {
    throw new Error(
      'ServeQR single-node guard blocked multi-instance startup: Socket.IO rooms, refresh-token revocation, menu cache, and rate limiters currently use in-process memory. Run exactly 1 instance until Redis is configured.'
    );
  }
}

const parsedEnv = parseAndValidateEnv(process.env);

if (!parsedEnv.success) {
  const issueSummary = parsedEnv.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  console.error(`❌ Invalid environment configuration: ${issueSummary}`);
  process.exit(1);
}

export const env = parsedEnv.data;
