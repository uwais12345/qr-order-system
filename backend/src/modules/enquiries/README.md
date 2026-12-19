# Assistant email

Set the following backend environment variables in the deployment environment.
Use the Gmail account's Google App Password for `SMTP_PASS`. Keep it in the
backend secret manager or local ignored environment file.

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-gmail-address
SMTP_PASS=your-google-app-password
EMAIL_FROM=your-gmail-address
EMAIL_TO=your-admin-address
EMAIL_ENABLED=true
```

Run `npm run email:verify` from `backend` to check connection and authentication
without sending mail. After verification, submit one synthetic enquiry through
the Assistant and check the configured inbox and Reply-To. SMTP acceptance
does not guarantee inbox delivery.

Render free web services block outbound SMTP on ports 465 and 587. The included
Render blueprint specifies a paid Starter service. Confirm the actual deployed
service plan before enabling SMTP. See https://render.com/docs/outbound-connections.

The endpoint uses a bounded in-memory idempotency cache and IP rate limits.
These reset on restart and are local to each instance. Multiple instances
require a shared store for cross-instance protection. An SMTP timeout after
acceptance can leave delivery uncertain, so a retry can occasionally duplicate
an email.
