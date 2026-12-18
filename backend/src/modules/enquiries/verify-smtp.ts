import 'dotenv/config';
import nodemailer from 'nodemailer';
import { smtpConfig } from './enquiry.service.js';

try {
  const { host, port, secure, requireTLS, auth } = smtpConfig();
  const transport = nodemailer.createTransport({ host, port, secure, requireTLS, auth,
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000 });
  await transport.verify();
  transport.close();
  console.log('SMTP connection and authentication verified. No email was sent.');
} catch {
  const required = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM', 'EMAIL_TO'] as const;
  if (process.env.EMAIL_ENABLED !== 'true') {
    console.error('Email is disabled. Set EMAIL_ENABLED=true in backend/.env.');
  } else {
    const missing = required.filter(key => !process.env[key]?.trim());
    if (missing.length) console.error('Missing backend configuration variables: ' + missing.join(', '));
    else console.error('SMTP verification failed. Check Gmail App Password, SMTP settings and network access.');
  }
  process.exitCode = 1;
}
