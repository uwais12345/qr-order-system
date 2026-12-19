import { env } from '../../config/env.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]!);

/** Plain, branded notification for the team receiving a website enquiry. */
export function renderEnquiryEmail(rows: string[][], enquiryType: string) {
  // Email clients need an absolute HTTPS URL for externally hosted images.
  const publicUrl = env.APP_PUBLIC_URL;
  const logoUrl = /^https:\/\//i.test(publicUrl) ? `${new URL(publicUrl).origin}/icons/icon-192.png` : null;
  const details = rows.filter(([label]) => !['Enquiry', 'Submitted (UTC)', 'Reference'].includes(label));
  const metadata = rows.filter(([label]) => ['Submitted (UTC)', 'Reference'].includes(label));
  const detailRows = (items: string[][]) => items.map(([label, value]) => `
    <tr><td style="padding:5px 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:#25332d;word-break:break-word;">
      <strong style="font-weight:700;">${escapeHtml(label)}</strong><br>
      ${escapeHtml(value).replace(/\n/g, '<br>')}
    </td></tr>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#17251f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#ffffff;"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;">
    <tr><td align="center" style="padding:28px 20px 24px;border-bottom:1px solid #dce5df;">
      ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" width="32" height="32" alt="" style="display:inline-block;vertical-align:middle;border:0;margin-right:8px;">` : ''}<span style="display:inline-block;vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:26px;line-height:32px;font-weight:700;letter-spacing:-1px;color:#087f5b;">BuffetQR</span>
    </td></tr>
    <tr><td style="padding:24px 20px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:25px;color:#17251f;">
      <p style="margin:0 0 20px;">Dear BuffetQR team,</p>
      <p style="margin:0 0 22px;">A new <strong>${escapeHtml(enquiryType)}</strong> enquiry was submitted through the BuffetQR website. The details are below.</p>
      <p style="margin:0 0 8px;font-size:18px;line-height:25px;font-weight:700;">Enquiry details</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${detailRows(details)}</table>
      <div style="margin-top:20px;padding-top:16px;border-top:1px solid #dce5df;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${detailRows(metadata)}</table>
      </div>
      <p style="margin:22px 0 0;font-size:14px;line-height:22px;color:#52645d;">You can reply directly to this email to contact the customer.</p>
    </td></tr>
    <tr><td style="padding:16px 20px;border-top:1px solid #dce5df;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:19px;color:#52645d;">
      BuffetQR · Website notification
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}
