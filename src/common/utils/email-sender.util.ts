import nodemailer, { type Transporter } from 'nodemailer';

export interface EmailSenderConfig {
  user?: string;
  pass?: string;
  host?: string;
  port?: number;
  secure?: boolean;
  from?: string;
  text?: string;
}

/**
 * Sends an HTML email using Nodemailer SMTP (defaults to Gmail SMTP with
 * OWN_MAIL / OWN_MAIL_PASS, and also supports Mailtrap / Brevo via SMTP_HOST & SMTP_PORT).
 */
export async function emailSender(
  to: string,
  html: string,
  subject: string,
  config: EmailSenderConfig = {},
): Promise<string> {
  const user = (config.user ?? process.env.OWN_MAIL ?? '').trim();
  const rawPass = config.pass ?? process.env.OWN_MAIL_PASS ?? '';
  const pass = rawPass.replace(/\s+/g, '');

  if (!user || !pass) {
    throw new Error(
      'Email credentials are missing. Set OWN_MAIL and OWN_MAIL_PASS in .env.',
    );
  }

  const host = (
    config.host ??
    process.env.SMTP_HOST ??
    'smtp.gmail.com'
  ).trim();
  const port = config.port ?? Number(process.env.SMTP_PORT ?? 587);
  const secure = config.secure ?? process.env.SMTP_SECURE === 'true';
  const from = (config.from ?? `"GoalShare" <${user}>`).trim();

  const transporter: Transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
    tls: {
      rejectUnauthorized: false,
    },
  });

  try {
    const info = (await transporter.sendMail({
      from,
      to,
      subject,
      html,
      ...(config.text ? { text: config.text } : {}),
    })) as { messageId?: string };

    return String(info.messageId ?? '');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to send email via SMTP (${host}:${port}): ${message}`,
    );
  } finally {
    transporter.close();
  }
}

export default emailSender;
