# Public Enquiry Email Delivery

The `POST /api/v1/public/enquiries` endpoint supports two backend email providers:

## Option 1 — Resend HTTPS API (Recommended for Render Free & Starter)

Render Free web services block outbound SMTP on ports 465 and 587. Use Resend over HTTPS:

```env
EMAIL_ENABLED=true
EMAIL_PROVIDER=resend
RESEND_API_KEY=<your-resend-api-key>
EMAIL_FROM=noreply@buffetqr.in
EMAIL_TO=<company-inbox-address>
```

Notes:
- `EMAIL_FROM` must belong to a **verified domain in Resend** (accepts either `noreply@buffetqr.in` or `BuffetQR <noreply@buffetqr.in>`).
- `EMAIL_TO` is the internal recipient inbox receiving demo and contact enquiries.
- Customer email is set as `reply_to` after strict validation.
- Never place `RESEND_API_KEY` or `EMAIL_TO` in frontend variables.

## Option 2 — SMTP (Requires Render Paid Starter+ or host allowing ports 465/587)

```env
EMAIL_ENABLED=true
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=<your-gmail-address>
SMTP_PASS=<your-google-app-password>
EMAIL_FROM=<your-gmail-address>
EMAIL_TO=<company-inbox-address>
```

- Port `465` requires `SMTP_SECURE=true`. Port `587` requires `SMTP_SECURE=false`.
- Run `npm run email:verify` from `backend` to verify configuration/SMTP auth without sending mail.

## Troubleshooting HTTP 503

Check Render backend logs for structured `module: "enquiries"` entries (no secrets or PII are logged):

| Log `reason` | Cause & Fix |
| --- | --- |
| `EMAIL_DISABLED` | Set `EMAIL_ENABLED=true` |
| `INVALID_EMAIL_PROVIDER` | Set `EMAIL_PROVIDER` to `resend` or `smtp` |
| `INVALID_RESEND_CONFIG` | Fix the listed `invalidVars` names |
| `INVALID_SMTP_CONFIG` | Fix the listed `invalidVars` names |
| `RESEND_HTTP_ERROR` (`providerStatus: 401`) | Invalid or revoked `RESEND_API_KEY` |
| `RESEND_HTTP_ERROR` (`providerStatus: 403`) | `EMAIL_FROM` domain is not verified in Resend |
| `RESEND_TIMEOUT` / `RESEND_NETWORK_ERROR` | Temporary network or Resend outage |
| `SMTP_SEND_ERROR` (`ETIMEDOUT` / `ECONNREFUSED`) | Outbound SMTP port blocked (switch to `EMAIL_PROVIDER=resend`) |
| `SMTP_SEND_ERROR` (`EAUTH`) | Invalid SMTP username or app password |
