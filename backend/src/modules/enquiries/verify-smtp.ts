import 'dotenv/config';
import nodemailer from 'nodemailer';
import { enquiryEmailConfig } from './enquiry.service.js';

try {
  const config = enquiryEmailConfig();
  if (config.provider === 'resend') {
    console.log(
      `Resend enquiry configuration verified (sender domain: ${config.from.split('@')[1] ?? 'unknown'}). No email was sent.`
    );
  } else {
    const { host, port, secure, requireTLS, auth } = config;
    const transport = nodemailer.createTransport({
      host,
      port,
      secure,
      requireTLS,
      auth,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 15000,
    });
    await transport.verify();
    transport.close();
    console.log('SMTP connection and authentication verified. No email was sent.');
  }
} catch {
  const provider = (process.env.EMAIL_PROVIDER || 'smtp').trim().toLowerCase();
  if (process.env.EMAIL_ENABLED !== 'true') {
    console.error('Email is disabled. Set EMAIL_ENABLED=true.');
  } else if (provider === 'resend') {
    const required = ['EMAIL_FROM', 'EMAIL_TO', 'RESEND_API_KEY'] as const;
    const missing = required.filter((key) => !process.env[key]?.trim());
    if (missing.length) {
      console.error('Missing backend configuration variables: ' + missing.join(', '));
    } else {
      console.error('Resend configuration invalid. Check EMAIL_FROM, EMAIL_TO, and RESEND_API_KEY format.');
    }
  } else if (provider === 'smtp') {
    const required = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM', 'EMAIL_TO'] as const;
    const missing = required.filter((key) => !process.env[key]?.trim());
    if (missing.length) {
      console.error('Missing backend configuration variables: ' + missing.join(', '));
    } else {
      console.error('SMTP verification failed. Check SMTP credentials, port/secure pairing, and network access.');
    }
  } else {
    console.error('Invalid EMAIL_PROVIDER. Supported values: resend, smtp.');
  }
  process.exitCode = 1;
}
