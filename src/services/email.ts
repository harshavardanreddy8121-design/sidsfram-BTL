import nodemailer from 'nodemailer';

export interface SendReportEmailParams {
  to: string[];
  cc: string[];
  subject: string;
  bodyText: string;
  pdfBuffer?: Buffer;
  pdfFilename?: string;
  gmailAccessToken?: string;
  senderName?: string;
  senderEmail?: string | null;
}

export interface SendEmailResult {
  success: boolean;
  provider: 'gmail_api' | 'smtp' | 'none';
  status: 'SENT' | 'FAILED' | 'PENDING_AUTH';
  code?: string;
  messageId?: string;
  error?: string;
}

function sanitizeHeaderValue(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function encodeRfc2047Subject(rawSubject: string): string {
  const clean = sanitizeHeaderValue(rawSubject);
  // Encode non-ASCII characters (e.g., en-dash '–') as UTF-8 Base64 so Gmail/SMTP never rejects headers
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  const b64 = Buffer.from(clean, 'utf8').toString('base64');
  return `=?UTF-8?B?${b64}?=`;
}

function buildMimeMessageWithAttachment(params: SendReportEmailParams): string {
  const boundary = `sidsfarm_btl_${Date.now()}`;
  const validTo = (params.to || []).map(sanitizeHeaderValue).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));
  const validCc = (params.cc || []).map(sanitizeHeaderValue).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));
  const toHeader = validTo.join(', ');
  const ccHeader = validCc.length > 0 ? `Cc: ${validCc.join(', ')}` : '';
  const senderLabel = sanitizeHeaderValue(params.senderName || 'Sids Farm BTL Marketing Team').replace(/"/g, '');
  const senderEmail = sanitizeHeaderValue(params.senderEmail || '');
  const hasValidSenderEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(senderEmail);

  // Use a real authenticated email address if available; otherwise omit From so Gmail API fills it automatically
  const headers: string[] = [];
  if (hasValidSenderEmail) {
    headers.push(`From: "${senderLabel}" <${senderEmail}>`);
  }
  headers.push(`To: ${toHeader}`);
  if (ccHeader) headers.push(ccHeader);
  headers.push(`Subject: ${encodeRfc2047Subject(params.subject)}`);
  headers.push('MIME-Version: 1.0');
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

  const parts: string[] = [
    ...headers,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.bodyText,
  ];

  if (params.pdfBuffer && params.pdfFilename) {
    const safeFilename = sanitizeHeaderValue(params.pdfFilename).replace(/"/g, '') || 'Report.pdf';
    const base64Pdf = params.pdfBuffer.toString('base64');
    const wrappedBase64 = base64Pdf.match(/.{1,76}/g)?.join('\r\n') || base64Pdf;
    parts.push(
      '',
      `--${boundary}`,
      `Content-Type: application/pdf; name="${safeFilename}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${safeFilename}"`,
      '',
      wrappedBase64
    );
  }

  parts.push('', `--${boundary}--`);
  return parts.join('\r\n');
}

export async function sendLeadershipEmail(params: SendReportEmailParams): Promise<SendEmailResult> {
  const validRecipients = (params.to || [])
    .map(sanitizeHeaderValue)
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));

  if (validRecipients.length === 0) {
    return {
      success: false,
      provider: 'none',
      status: 'FAILED',
      error: 'No valid leadership email recipients configured in Email Automation settings.',
    };
  }

  let gmailFailureReason: string | null = null;
  let gmailAuthNeeded = false;

  // 1. Prefer Gmail API using the authenticated user's OAuth token
  if (params.gmailAccessToken) {
    try {
      const rawMime = buildMimeMessageWithAttachment({ ...params, to: validRecipients });
      const encodedMessage = Buffer.from(rawMime, 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

      const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.gmailAccessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw: encodedMessage }),
      });

      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        return {
          success: true,
          provider: 'gmail_api',
          status: 'SENT',
          messageId: data.id,
        };
      }

      const errText = await res.text().catch(() => '');
      let parsedMsg = errText.slice(0, 220);
      try {
        const parsed = JSON.parse(errText);
        if (parsed?.error?.message) parsedMsg = String(parsed.error.message);
      } catch {
        // ignore JSON parse failure
      }
      console.warn('Gmail API send warning:', res.status, parsedMsg);

      if (res.status === 401 || res.status === 403 || /insufficient|scope|credentials|unauthenticated/i.test(parsedMsg)) {
        gmailAuthNeeded = true;
        gmailFailureReason = 'Gmail send permission expired or not yet authorized for this account.';
      } else {
        gmailFailureReason = `Gmail delivery issue (${res.status}): ${parsedMsg}`;
      }
    } catch (err: any) {
      gmailFailureReason = err?.message || 'Gmail API network error';
    }
  }

  // 2. Fallback to configured SMTP credentials if present in environment
  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT || 587) === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });

      const validCc = (params.cc || [])
        .map(sanitizeHeaderValue)
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));

      const info = await transporter.sendMail({
        from: process.env.SMTP_FROM || `"${sanitizeHeaderValue(params.senderName || 'Sids Farm BTL Marketing Team')}" <${smtpUser}>`,
        to: validRecipients.join(', '),
        cc: validCc.length > 0 ? validCc.join(', ') : undefined,
        subject: sanitizeHeaderValue(params.subject),
        text: params.bodyText,
        attachments:
          params.pdfBuffer && params.pdfFilename
            ? [{ filename: sanitizeHeaderValue(params.pdfFilename), content: params.pdfBuffer, contentType: 'application/pdf' }]
            : undefined,
      });

      return {
        success: true,
        provider: 'smtp',
        status: 'SENT',
        messageId: info.messageId,
      };
    } catch (err: any) {
      return {
        success: false,
        provider: 'smtp',
        status: 'FAILED',
        error: err?.message || 'SMTP delivery failed',
      };
    }
  }

  if (gmailAuthNeeded || !params.gmailAccessToken) {
    return {
      success: false,
      provider: params.gmailAccessToken ? 'gmail_api' : 'none',
      status: 'PENDING_AUTH',
      code: 'GMAIL_AUTH_REQUIRED',
      error:
        gmailFailureReason ||
        'Report saved. Click "Send Email" to authorize Gmail or use "Open in Mail App" to send directly.',
    };
  }

  return {
    success: false,
    provider: 'gmail_api',
    status: 'FAILED',
    error: gmailFailureReason || 'Email delivery failed.',
  };
}
