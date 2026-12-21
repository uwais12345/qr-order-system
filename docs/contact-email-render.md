# Contact email on Render

The public contact form sends an email to the team inbox in `EMAIL_TO`. Replies go to the visitor's email address. A successful response means the email provider accepted the message. Check the provider's delivery activity and the inbox to confirm delivery.

Render Free web services block outbound SMTP ports 25, 465 and 587. Use the Resend HTTPS provider for this service. See [Render's Free service limits](https://render.com/docs/free) and [Resend's email API](https://resend.com/docs/api-reference/emails/send-email).

1. Create or open the team's Resend account. Verify the sending domain in Resend using the DNS records it supplies.
2. In the Render backend service's Environment settings, set `EMAIL_ENABLED=true`, `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` to the API key, `EMAIL_FROM` to a plain email address on the verified domain (for example `hello@buffetqr.in`), and `EMAIL_TO` to the team's receiving inbox. Keep the key in Render's secret environment settings.
3. Redeploy the backend after saving the settings. Submit a clearly labelled test enquiry with the team's permission, then check Resend activity and the inbox.

Existing deployments can keep `EMAIL_PROVIDER=smtp` and their existing SMTP settings on a host that permits SMTP. The default remains `smtp` for compatibility.
