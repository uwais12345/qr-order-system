export interface BillingGatewayStatusDto {
  configured: boolean;
  mode: 'LIVE' | 'TEST' | 'UNCONFIGURED';
  source: 'DATABASE' | 'ENV' | 'NONE';
  keyIdMasked: string | null;
  secretConfigured: boolean;
  webhookSecretConfigured: boolean;
  receiverName: string;
  supportEmail: string;
  gstin: string | null;
  allowRestaurantSelfCancel: boolean;
  allowRestaurantOnlinePay: boolean;
  lastVerifiedAt: string | null;
}

export interface SubscriptionPaymentRecordDto {
  invoiceNumber: string;
  restaurantId?: string;
  restaurantName?: string;
  planCode: string;
  planName: string;
  billingCycle: string;
  amountInr: number;
  currency: string;
  status: 'INITIATED' | 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED';
  paymentMethod: string;
  methodSummary: string | null;
  provider?: string;
  providerOrderRef: string | null;
  providerPaymentRef: string | null;
  failureReason: string | null;
  failureCode?: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  failedAt: string | null;
  createdAt: string;
}

export interface BillingAdminSubscriptionRowDto {
  restaurantId: string;
  restaurantName: string;
  slug: string;
  logoUrl: string | null;
  restaurantStatus: string;
  planCode: string;
  planName: string;
  billingCycle: string;
  effectiveMonthlyRateInr: number;
  effectiveAnnualRateInr: number;
  hasCustomPricing: boolean;
  status: string;
  paymentStatus: string;
  startsAt: string | null;
  endsAt: string | null;
  nextBillingAt: string | null;
  autoRenew: boolean;
  cancelAtPeriodEnd: boolean;
  cancelledAt: string | null;
  providerSubscriptionId?: string | null;
  mandateStatus?: string | null;
  shortUrl?: string | null;
  paymentMethodLabel: string | null;
  latestPayment: SubscriptionPaymentRecordDto | null;
}

export interface BillingAdminOverviewDto {
  metrics: {
    currentMonthRevenueInr: number;
    previousMonthRevenueInr: number;
    totalCollectedRevenueInr: number;
    mrrInr: number;
    activeSubscriptionsCount: number;
    pastDueCount: number;
    failedPaymentsCount: number;
    cancelledCount: number;
    cancelScheduledCount: number;
  };
  monthlyRevenueTrend: Array<{
    month: string;
    label: string;
    collectedInr: number;
    succeededCount: number;
    failedCount: number;
  }>;
  gateway: BillingGatewayStatusDto;
  plans: any[];
  subscriptions: BillingAdminSubscriptionRowDto[];
  recentPayments: SubscriptionPaymentRecordDto[];
}

export interface TenantBillingSummaryDto {
  restaurantId: string;
  restaurantName: string;
  currentSubscription: {
    id?: string;
    planCode: string;
    planName: string;
    status: string;
    billingCycle: string;
    paymentStatus: string;
    providerSubscriptionId?: string | null;
    mandateStatus?: string | null;
    shortUrl?: string | null;
    monthlyRateInr: number;
    annualRateInr: number;
    effectiveAmountInr: number;
    hasCustomPricing: boolean;
    startsAt: string;
    endsAt: string | null;
    nextBillingAt: string | null;
    autoRenew: boolean;
    cancelAtPeriodEnd: boolean;
    cancelledAt: string | null;
    cancellationReason: string | null;
    paymentMethodLabel: string | null;
    featureConfig: Record<string, unknown> | null;
  } | null;
  nextPayment: {
    amountInr: number;
    monthlyRateInr: number;
    annualRateInr: number;
    currency: string;
    billingCycle: string;
    dueDate: string | null;
    canPayOnline: boolean;
    latestFailedInvoice: SubscriptionPaymentRecordDto | null;
  };
  gateway: {
    onlinePaymentAvailable: boolean;
    allowSelfCancel: boolean;
    mode: 'LIVE' | 'TEST' | 'UNCONFIGURED';
    receiverName: string;
    supportEmail: string;
    gstin: string | null;
  };
  availablePlans: any[];
  paymentHistory: SubscriptionPaymentRecordDto[];
}

export interface BillingInvoiceDto {
  invoiceNumber: string;
  status: string;
  currency: string;
  amountInr: number;
  billingCycle: string;
  issuedAt: string;
  paidAt: string | null;
  failedAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  paymentMethod: string;
  methodSummary: string | null;
  providerOrderRef: string | null;
  providerPaymentRef: string | null;
  failureReason: string | null;
  seller: {
    name: string;
    email: string;
    gstin: string | null;
  };
  buyer: {
    restaurantId: string;
    restaurantName: string;
    ownerName: string;
    email: string;
    phone: string;
    address: string;
  };
  lineItems: Array<{
    description: string;
    planCode: string;
    periodStart: string | null;
    periodEnd: string | null;
    amountInr: number;
  }>;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInr(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildPrintableInvoiceHtml(invoice: BillingInvoiceDto): string {
  const rowsHtml = invoice.lineItems
    .map(
      (item) => `
      <tr>
        <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;color:#172b4d;font-weight:600;">
          ${escapeHtml(item.description)}
          ${
            item.periodStart || item.periodEnd
              ? `<div style="font-size:12px;color:#64748b;font-weight:400;margin-top:4px;">Service Period: ${escapeHtml(
                  item.periodStart || '—'
                )} to ${escapeHtml(item.periodEnd || '—')}</div>`
              : ''
          }
        </td>
        <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-weight:700;color:#172b4d;">
          ${escapeHtml(formatInr(item.amountInr))}
        </td>
      </tr>`
    )
    .join('');

  const issuedDate = invoice.issuedAt ? invoice.issuedAt.slice(0, 10) : '';
  const paidDate = invoice.paidAt ? invoice.paidAt.slice(0, 10) : 'Pending';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1e293b; background: #f8fafc; margin: 0; padding: 32px; }
    .card { max-width: 740px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; flex-wrap: wrap; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    table { width: 100%; border-collapse: collapse; margin-top: 24px; }
    @media print { body { background: #fff; padding: 0; } .card { border: none; } }
  </style>
</head>
<body>
  <div class="card">
    <div class="row" style="border-bottom:1px solid #e2e8f0;padding-bottom:20px;">
      <div>
        <div style="font-size:20px;font-weight:800;color:#172b4d;">${escapeHtml(invoice.seller.name)}</div>
        <div style="font-size:13px;color:#475569;margin-top:4px;">${escapeHtml(invoice.seller.email)}</div>
        ${
          invoice.seller.gstin
            ? `<div style="font-size:12px;color:#64748b;font-family:monospace;margin-top:2px;">GSTIN: ${escapeHtml(invoice.seller.gstin)}</div>`
            : ''
        }
      </div>
      <div style="text-align:right;">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;">Subscription Invoice</div>
        <div style="font-size:18px;font-weight:800;font-family:monospace;color:#172b4d;margin-top:2px;">${escapeHtml(invoice.invoiceNumber)}</div>
        <div style="margin-top:6px;"><span class="badge">${escapeHtml(invoice.status)}</span></div>
      </div>
    </div>

    <div class="row" style="margin-top:24px;font-size:13px;">
      <div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b;margin-bottom:6px;">Billed To</div>
        <div style="font-weight:700;color:#172b4d;">${escapeHtml(invoice.buyer.restaurantName)} (${escapeHtml(invoice.buyer.restaurantId)})</div>
        <div style="color:#475569;margin-top:2px;">Attn: ${escapeHtml(invoice.buyer.ownerName)}</div>
        <div style="color:#475569;">${escapeHtml(invoice.buyer.email)}${invoice.buyer.phone ? ` · ${escapeHtml(invoice.buyer.phone)}` : ''}</div>
        ${invoice.buyer.address ? `<div style="color:#64748b;margin-top:2px;">${escapeHtml(invoice.buyer.address)}</div>` : ''}
      </div>
      <div style="text-align:right;">
        <div><strong>Issued Date:</strong> ${escapeHtml(issuedDate)}</div>
        <div style="margin-top:4px;"><strong>Paid Date:</strong> ${escapeHtml(paidDate)}</div>
        <div style="margin-top:4px;"><strong>Method:</strong> ${escapeHtml(invoice.methodSummary || invoice.paymentMethod)}</div>
        ${
          invoice.providerPaymentRef
            ? `<div style="margin-top:4px;font-family:monospace;font-size:12px;color:#475569;">Ref: ${escapeHtml(invoice.providerPaymentRef)}</div>`
            : ''
        }
      </div>
    </div>

    <table>
      <thead>
        <tr style="background:#f8fafc;border-bottom:1px solid #cbd5e1;font-size:12px;color:#475569;">
          <th style="padding:10px;text-align:left;">Description</th>
          <th style="padding:10px;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div style="margin-top:20px;text-align:right;">
      <div style="font-size:12px;color:#64748b;">Total Amount (${escapeHtml(invoice.currency)})</div>
      <div style="font-size:24px;font-weight:800;font-family:monospace;color:#087f5b;margin-top:4px;">
        ${escapeHtml(formatInr(invoice.amountInr))}
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function downloadInvoiceHtml(invoice: BillingInvoiceDto): void {
  const html = buildPrintableInvoiceHtml(invoice);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${invoice.invoiceNumber}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
