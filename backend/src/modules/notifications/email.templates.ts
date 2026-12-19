/**
 * Transactional HTML email templates for the Buffet QR SaaS lifecycle.
 *
 * Every dynamic value is HTML-escaped. Templates never contain passwords; account access
 * is always granted through a single-use, expiring activation link.
 */

export const EMAIL_TYPES = {
  DEMO_REQUEST_ADMIN_ALERT: 'DEMO_REQUEST_ADMIN_ALERT',
  DEMO_REQUEST_ACKNOWLEDGEMENT: 'DEMO_REQUEST_ACKNOWLEDGEMENT',
  DEMO_REQUEST_APPROVED: 'DEMO_REQUEST_APPROVED',
  DEMO_REQUEST_REJECTED: 'DEMO_REQUEST_REJECTED',
  ACCOUNT_ACTIVATION: 'ACCOUNT_ACTIVATION',
  WELCOME_ACTIVATED: 'WELCOME_ACTIVATED',
  TRIAL_EXPIRY_REMINDER: 'TRIAL_EXPIRY_REMINDER',
  TRIAL_EXPIRED: 'TRIAL_EXPIRED',
  PAYMENT_SUCCESS: 'PAYMENT_SUCCESS',
  SUBSCRIPTION_RENEWAL_REMINDER: 'SUBSCRIPTION_RENEWAL_REMINDER',
} as const;

export type EmailType = (typeof EMAIL_TYPES)[keyof typeof EMAIL_TYPES];

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const BRAND = {
  name: 'Buffet QR',
  primary: '#087F5B',
  ink: '#161412',
  muted: '#5B6472',
  surface: '#F5F7F6',
};

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatEmailDate(date: Date | string | null | undefined): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(amount);
}

interface LayoutOptions {
  preheader: string;
  heading: string;
  paragraphs: string[]; // already-escaped HTML fragments
  details?: { label: string; value: string }[]; // raw values; escaped here
  cta?: { label: string; url: string };
  footnote?: string; // already-escaped HTML fragment
}

function renderLayout(opts: LayoutOptions): string {
  const detailsHtml = opts.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border:1px solid #E3E8E6;border-radius:10px;border-collapse:separate;">
        ${opts.details
          .map(
            (d, i) => `<tr>
              <td style="padding:10px 14px;font-size:13px;color:${BRAND.muted};${i > 0 ? 'border-top:1px solid #EEF1F0;' : ''}width:42%;">${escapeHtml(d.label)}</td>
              <td style="padding:10px 14px;font-size:13px;color:${BRAND.ink};font-weight:600;${i > 0 ? 'border-top:1px solid #EEF1F0;' : ''}">${escapeHtml(d.value)}</td>
            </tr>`
          )
          .join('')}
      </table>`
    : '';

  const ctaHtml = opts.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;">
        <tr><td style="border-radius:10px;background:${BRAND.primary};">
          <a href="${escapeHtml(opts.cta.url)}" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">${escapeHtml(opts.cta.label)}</a>
        </td></tr>
      </table>
      <p style="margin:0 0 16px;font-size:12px;color:${BRAND.muted};line-height:1.6;">If the button does not work, copy this link into your browser:<br><span style="word-break:break-all;color:${BRAND.primary};">${escapeHtml(opts.cta.url)}</span></p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(opts.heading)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.surface};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.surface};padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #E3E8E6;">
      <tr><td style="background:${BRAND.ink};padding:20px 28px;">
        <span style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.2px;">Buffet<span style="color:#34D399;"> QR</span></span>
      </td></tr>
      <tr><td style="padding:30px 28px 8px;">
        <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${BRAND.ink};">${escapeHtml(opts.heading)}</h1>
        ${opts.paragraphs
          .map((p) => `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#2F3640;">${p}</p>`)
          .join('')}
        ${detailsHtml}
        ${ctaHtml}
        ${opts.footnote ? `<p style="margin:0 0 20px;font-size:12px;line-height:1.6;color:${BRAND.muted};">${opts.footnote}</p>` : ''}
      </td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid #EEF1F0;font-size:11px;line-height:1.6;color:${BRAND.muted};">
        You are receiving this email because of activity on your ${BRAND.name} account or request.<br>
        &copy; ${new Date().getFullYear()} ${BRAND.name}. Digital QR ordering for restaurants.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

function renderText(heading: string, lines: (string | null | undefined)[]): string {
  return [heading, '', ...lines.filter((l): l is string => typeof l === 'string')].join('\n');
}

// ---------------------------------------------------------------------------
// 1. New demo request → Super Admin
// ---------------------------------------------------------------------------
export function demoRequestAdminAlertEmail(input: {
  referenceCode: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  branchCount: number;
  restaurantType: string;
  requirements?: string | null;
  reviewUrl: string;
}): RenderedEmail {
  const subject = `New demo request ${input.referenceCode} — ${input.businessName}`;
  const details = [
    { label: 'Request ID', value: input.referenceCode },
    { label: 'Business', value: input.businessName },
    { label: 'Owner', value: input.ownerName },
    { label: 'Email', value: input.email },
    { label: 'Phone', value: input.phone },
    { label: 'Branches', value: String(input.branchCount) },
    { label: 'Restaurant type', value: input.restaurantType },
  ];
  return {
    subject,
    html: renderLayout({
      preheader: `${input.businessName} requested a Buffet QR demo.`,
      heading: 'New demo request received',
      paragraphs: [
        `<strong>${escapeHtml(input.businessName)}</strong> has requested a free demo. The request is <strong>PENDING</strong> review.`,
        ...(input.requirements
          ? [`<em>Additional requirements:</em><br>${escapeHtml(input.requirements).replace(/\n/g, '<br>')}`]
          : []),
      ],
      details,
      cta: { label: 'Review request', url: input.reviewUrl },
    }),
    text: renderText('New demo request received', [
      ...details.map((d) => `${d.label}: ${d.value}`),
      input.requirements ? `Requirements: ${input.requirements}` : null,
      '',
      `Review: ${input.reviewUrl}`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// 2. Demo request acknowledgement → customer
// ---------------------------------------------------------------------------
export function demoRequestAcknowledgementEmail(input: {
  referenceCode: string;
  ownerName: string;
  businessName: string;
  websiteUrl: string;
}): RenderedEmail {
  const subject = `We received your Buffet QR demo request (${input.referenceCode})`;
  return {
    subject,
    html: renderLayout({
      preheader: 'Thanks for your interest in Buffet QR. Our team will be in touch shortly.',
      heading: `Thanks, ${input.ownerName}!`,
      paragraphs: [
        `We have received your request for a free Buffet QR demo for <strong>${escapeHtml(input.businessName)}</strong>.`,
        'Our onboarding team will review your details and contact you within one business day. Once your request is approved, you will receive a secure link to activate your restaurant workspace and start a 30-day free trial.',
        'No action is needed from you right now.',
      ],
      details: [
        { label: 'Request ID', value: input.referenceCode },
        { label: 'Status', value: 'Pending review' },
      ],
      cta: { label: 'Visit Buffet QR', url: input.websiteUrl },
    }),
    text: renderText(`Thanks, ${input.ownerName}!`, [
      `We have received your Buffet QR demo request for ${input.businessName}.`,
      `Request ID: ${input.referenceCode}`,
      'Status: Pending review',
      'Our team will contact you within one business day.',
    ]),
  };
}

// ---------------------------------------------------------------------------
// 3. Demo approved → welcome + activation link + trial details
// ---------------------------------------------------------------------------
export function demoApprovedWelcomeEmail(input: {
  ownerName: string;
  restaurantName: string;
  restaurantPublicId: string;
  loginUrl: string;
  activationUrl: string;
  activationExpiresAt: Date;
  trialDays: number;
  trialEndsAt: Date;
}): RenderedEmail {
  const subject = `Welcome to Buffet QR — activate ${input.restaurantName}`;
  const details = [
    { label: 'Restaurant ID', value: input.restaurantPublicId },
    { label: 'Free trial', value: `${input.trialDays} days` },
    { label: 'Trial ends on', value: formatEmailDate(input.trialEndsAt) },
    { label: 'Login URL', value: input.loginUrl },
    { label: 'Activation link valid until', value: formatEmailDate(input.activationExpiresAt) },
  ];
  return {
    subject,
    html: renderLayout({
      preheader: `Your ${input.trialDays}-day Buffet QR free trial is ready.`,
      heading: `Welcome to Buffet QR, ${input.ownerName}!`,
      paragraphs: [
        `Your demo request has been approved and the workspace for <strong>${escapeHtml(input.restaurantName)}</strong> is ready, with a <strong>${input.trialDays}-day free trial</strong>.`,
        '<strong>To get started:</strong><br>1. Click <em>Activate my account</em> below.<br>2. Choose your own secure password.<br>3. You will be taken straight to your restaurant dashboard to add your menu, tables and QR codes.',
        'For your security we never send passwords by email. The activation link can be used once and expires automatically.',
      ],
      details,
      cta: { label: 'Activate my account', url: input.activationUrl },
      footnote: `After activation, sign in any time at ${escapeHtml(input.loginUrl)} with your email and the password you chose.`,
    }),
    text: renderText(`Welcome to Buffet QR, ${input.ownerName}!`, [
      `Your workspace for ${input.restaurantName} is ready with a ${input.trialDays}-day free trial.`,
      ...details.map((d) => `${d.label}: ${d.value}`),
      '',
      `Activate your account and set your password: ${input.activationUrl}`,
      'The link can be used once and expires automatically.',
    ]),
  };
}

// ---------------------------------------------------------------------------
// 3b. Demo request declined
// ---------------------------------------------------------------------------
export function demoRequestRejectedEmail(input: {
  ownerName: string;
  businessName: string;
  referenceCode: string;
  reason?: string | null;
  contactUrl: string;
}): RenderedEmail {
  const subject = `Update on your Buffet QR demo request (${input.referenceCode})`;
  return {
    subject,
    html: renderLayout({
      preheader: 'An update on your Buffet QR demo request.',
      heading: `Hi ${input.ownerName},`,
      paragraphs: [
        `Thank you for your interest in Buffet QR for <strong>${escapeHtml(input.businessName)}</strong>. After review, we are unable to proceed with this demo request at the moment.`,
        ...(input.reason ? [`<em>Note from our team:</em> ${escapeHtml(input.reason)}`] : []),
        'If you believe this was a mistake or your requirements have changed, please get in touch and we will be happy to help.',
      ],
      details: [{ label: 'Request ID', value: input.referenceCode }],
      cta: { label: 'Contact us', url: input.contactUrl },
    }),
    text: renderText(`Hi ${input.ownerName},`, [
      `We are unable to proceed with demo request ${input.referenceCode} for ${input.businessName} at the moment.`,
      input.reason ? `Note: ${input.reason}` : null,
      `Contact us: ${input.contactUrl}`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// 4. Account activation (re-issued link)
// ---------------------------------------------------------------------------
export function accountActivationEmail(input: {
  ownerName: string;
  restaurantName: string;
  activationUrl: string;
  activationExpiresAt: Date;
}): RenderedEmail {
  const subject = `Activate your Buffet QR account for ${input.restaurantName}`;
  return {
    subject,
    html: renderLayout({
      preheader: 'Your secure Buffet QR activation link.',
      heading: 'Activate your account',
      paragraphs: [
        `Hi ${escapeHtml(input.ownerName)}, here is a new secure link to activate the <strong>${escapeHtml(input.restaurantName)}</strong> workspace and set your password.`,
        'Any previous activation link has been disabled.',
      ],
      details: [{ label: 'Link valid until', value: formatEmailDate(input.activationExpiresAt) }],
      cta: { label: 'Set my password', url: input.activationUrl },
      footnote: 'If you did not expect this email, you can safely ignore it.',
    }),
    text: renderText('Activate your account', [
      `Activate ${input.restaurantName} and set your password: ${input.activationUrl}`,
      `Link valid until ${formatEmailDate(input.activationExpiresAt)}.`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// 5. Welcome (after activation)
// ---------------------------------------------------------------------------
export function welcomeActivatedEmail(input: {
  ownerName: string;
  restaurantName: string;
  restaurantPublicId: string;
  dashboardUrl: string;
  trialEndsAt?: Date | null;
}): RenderedEmail {
  const subject = `Your Buffet QR workspace is active`;
  const details = [
    { label: 'Restaurant', value: input.restaurantName },
    { label: 'Restaurant ID', value: input.restaurantPublicId },
    ...(input.trialEndsAt ? [{ label: 'Free trial ends on', value: formatEmailDate(input.trialEndsAt) }] : []),
  ];
  return {
    subject,
    html: renderLayout({
      preheader: 'Your account is activated — here is how to get the most out of Buffet QR.',
      heading: `You're all set, ${input.ownerName}!`,
      paragraphs: [
        'Your account is activated. A few quick steps to go live with QR ordering:',
        '1. <strong>Menu</strong> — add categories, dishes, prices and photos.<br>2. <strong>Tables</strong> — create your dining tables.<br>3. <strong>QR codes</strong> — print table QR codes and place them on tables.<br>4. <strong>Orders &amp; Kitchen</strong> — accept orders live on your dashboard or kitchen display.',
      ],
      details,
      cta: { label: 'Open my dashboard', url: input.dashboardUrl },
    }),
    text: renderText(`You're all set, ${input.ownerName}!`, [
      ...details.map((d) => `${d.label}: ${d.value}`),
      `Dashboard: ${input.dashboardUrl}`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// 6. Trial expiry reminder
// ---------------------------------------------------------------------------
export function trialExpiryReminderEmail(input: {
  ownerName: string;
  restaurantName: string;
  daysRemaining: number;
  trialEndsAt: Date;
  subscribeUrl: string;
}): RenderedEmail {
  const dayLabel = input.daysRemaining === 1 ? '1 day' : `${input.daysRemaining} days`;
  const subject = `Your Buffet QR free trial ends in ${dayLabel}`;
  return {
    subject,
    html: renderLayout({
      preheader: `Subscribe now to keep ${input.restaurantName} taking QR orders without interruption.`,
      heading: `${dayLabel} left in your free trial`,
      paragraphs: [
        `Hi ${escapeHtml(input.ownerName)}, the free trial for <strong>${escapeHtml(input.restaurantName)}</strong> ends on <strong>${escapeHtml(formatEmailDate(input.trialEndsAt))}</strong>.`,
        'Choose a plan before then to keep your dashboard, QR ordering and kitchen display running without interruption. Your menus, tables, orders and settings are always preserved.',
      ],
      cta: { label: 'Choose a plan', url: input.subscribeUrl },
    }),
    text: renderText(`${dayLabel} left in your free trial`, [
      `The free trial for ${input.restaurantName} ends on ${formatEmailDate(input.trialEndsAt)}.`,
      `Choose a plan: ${input.subscribeUrl}`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// 7. Trial expired
// ---------------------------------------------------------------------------
export function trialExpiredEmail(input: {
  ownerName: string;
  restaurantName: string;
  trialEndedAt: Date;
  subscribeUrl: string;
}): RenderedEmail {
  const subject = `Your Buffet QR free trial has ended`;
  return {
    subject,
    html: renderLayout({
      preheader: 'Subscribe to restore full access to your restaurant dashboard.',
      heading: 'Your free trial has ended',
      paragraphs: [
        `Hi ${escapeHtml(input.ownerName)}, the free trial for <strong>${escapeHtml(input.restaurantName)}</strong> ended on ${escapeHtml(formatEmailDate(input.trialEndedAt))}. Dashboard operations and customer QR ordering are paused.`,
        '<strong>Your data is safe.</strong> Menus, tables, orders, customers and settings are preserved. Subscribe to any plan and full access is restored immediately after payment.',
      ],
      cta: { label: 'Subscribe now', url: input.subscribeUrl },
    }),
    text: renderText('Your free trial has ended', [
      `The free trial for ${input.restaurantName} ended on ${formatEmailDate(input.trialEndedAt)}.`,
      'Your data is preserved. Subscribe to restore access:',
      input.subscribeUrl,
    ]),
  };
}

// ---------------------------------------------------------------------------
// 8. Payment success
// ---------------------------------------------------------------------------
export function paymentSuccessEmail(input: {
  ownerName: string;
  restaurantName: string;
  invoiceNumber: string;
  planName: string;
  billingCycle: string;
  amountInr: number;
  paidAt: Date | null;
  validUntil: Date | null;
  dashboardUrl: string;
}): RenderedEmail {
  const subject = `Payment received — ${input.invoiceNumber}`;
  const details = [
    { label: 'Invoice', value: input.invoiceNumber },
    { label: 'Plan', value: `${input.planName} (${input.billingCycle === 'ANNUAL' ? 'Yearly' : 'Monthly'})` },
    { label: 'Amount paid', value: formatInr(input.amountInr) },
    { label: 'Paid on', value: formatEmailDate(input.paidAt) },
    { label: 'Subscription valid until', value: formatEmailDate(input.validUntil) },
  ];
  return {
    subject,
    html: renderLayout({
      preheader: `Your ${input.planName} subscription is active.`,
      heading: 'Payment successful',
      paragraphs: [
        `Thank you, ${escapeHtml(input.ownerName)}. We have verified your payment and the subscription for <strong>${escapeHtml(input.restaurantName)}</strong> is now <strong>ACTIVE</strong>.`,
      ],
      details,
      cta: { label: 'Go to dashboard', url: input.dashboardUrl },
      footnote: 'A GST-ready invoice is available any time under Subscription in your dashboard.',
    }),
    text: renderText('Payment successful', [
      `The subscription for ${input.restaurantName} is now ACTIVE.`,
      ...details.map((d) => `${d.label}: ${d.value}`),
    ]),
  };
}

// ---------------------------------------------------------------------------
// 9. Subscription renewal reminder
// ---------------------------------------------------------------------------
export function subscriptionRenewalReminderEmail(input: {
  ownerName: string;
  restaurantName: string;
  planName: string;
  daysRemaining: number;
  endsAt: Date;
  autoRenew: boolean;
  subscribeUrl: string;
}): RenderedEmail {
  const dayLabel = input.daysRemaining === 1 ? '1 day' : `${input.daysRemaining} days`;
  const subject = `Your Buffet QR subscription renews in ${dayLabel}`;
  return {
    subject,
    html: renderLayout({
      preheader: `Your ${input.planName} plan is due on ${formatEmailDate(input.endsAt)}.`,
      heading: `Subscription due in ${dayLabel}`,
      paragraphs: [
        `Hi ${escapeHtml(input.ownerName)}, the <strong>${escapeHtml(input.planName)}</strong> plan for <strong>${escapeHtml(input.restaurantName)}</strong> is valid until <strong>${escapeHtml(formatEmailDate(input.endsAt))}</strong>.`,
        input.autoRenew
          ? 'If Auto-Pay is enabled, the renewal will be charged automatically. Otherwise please renew before the due date to avoid any interruption.'
          : 'Please renew before the due date to avoid any interruption to your dashboard and QR ordering.',
      ],
      cta: { label: 'Manage subscription', url: input.subscribeUrl },
    }),
    text: renderText(`Subscription due in ${dayLabel}`, [
      `${input.planName} for ${input.restaurantName} is valid until ${formatEmailDate(input.endsAt)}.`,
      `Manage subscription: ${input.subscribeUrl}`,
    ]),
  };
}
