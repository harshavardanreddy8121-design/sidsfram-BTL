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
}

export interface SendEmailResult {
  success: boolean;
  provider: 'gmail_api' | 'smtp' | 'none';
  status: 'SENT' | 'FAILED' | 'PENDING_AUTH';
  messageId?: string;
  error?: string;
}

function buildMimeMessageWithAttachment(params: SendReportEmailParams): string {
  const boundary = `sidsfarm_btl_${Date.now()}`;
  const toHeader = params.to.join(', ');
  const ccHeader = params.cc.length > 0 ? `Cc: ${params.cc.join(', ')}\r\n` : '';
  const senderLabel = params.senderName || 'Sids Farm BTL Marketing Team';

  const parts: string[] = [
    `From: "${senderLabel}" <me>`,
    `To: ${toHeader}`,
    ...(ccHeader ? [ccHeader.trimEnd()] : []),
    `Subject: ${params.subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    params.bodyText,
  ];

  if (params.pdfBuffer && params.pdfFilename) {
    const base64Pdf = params.pdfBuffer.toString('base64');
    const wrappedBase64 = base64Pdf.match(/.{1,76}/g)?.join('\r\n') || base64Pdf;
    parts.push(
      '',
      `--${boundary}`,
      `Content-Type: application/pdf; name="${params.pdfFilename}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${params.pdfFilename}"`,
      '',
      wrappedBase64
    );
  }

  parts.push('', `--${boundary}--`);
  return parts.join('\r\n');
}

export async function sendLeadershipEmail(params: SendReportEmailParams): Promise<SendEmailResult> {
  if (!params.to || params.to.length === 0) {
    return {
      success: false,
      provider: 'none',
      status: 'FAILED',
      error: 'No leadership recipients configured in Email Automation settings.',
    };
  }

  // 1. Prefer Gmail API using the authenticated user's OAuth token
  if (params.gmailAccessToken) {
    try {
      const rawMime = buildMimeMessageWithAttachment(params);
      const encodedMessage = Buffer.from(rawMime)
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

      if (!res.ok) {
        const errText = await res.text();
        console.error('Gmail API send error:', res.status, errText);
        return {
          success: false,
          provider: 'gmail_api',
          status: 'FAILED',
          error: `Gmail API rejected delivery (${res.status}): ${errText.slice(0, 200)}`,
        };
      }

      const data = (await res.json()) as { id?: string };
      return {
        success: true,
        provider: 'gmail_api',
        status: 'SENT',
        messageId: data.id,
      };
    } catch (err: any) {
      return {
        success: false,
        provider: 'gmail_api',
        status: 'FAILED',
        error: err?.message || 'Gmail API network error',
      };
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

      const info = await transporter.sendMail({
        from: process.env.SMTP_FROM || `"Sids Farm BTL Marketing Team" <${smtpUser}>`,
        to: params.to.join(', '),
        cc: params.cc.length > 0 ? params.cc.join(', ') : undefined,
        subject: params.subject,
        text: params.bodyText,
        attachments:
          params.pdfBuffer && params.pdfFilename
            ? [{ filename: params.pdfFilename, content: params.pdfBuffer, contentType: 'application/pdf' }]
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

  return {
    success: false,
    provider: 'none',
    status: 'PENDING_AUTH',
    error:
      'Report generated and saved. Connect Gmail (re-sign in with Gmail permission) or configure SMTP secrets to dispatch email externally.',
  };
}
