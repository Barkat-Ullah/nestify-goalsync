import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { emailSender } from '../common/utils/email-sender.util.js';
import type { EnvConfig } from '../config/env.schema.js';
import { OtpPurpose } from '../generated/prisma/client.js';

export interface SendOtpEmailOptions {
  to: string;
  otp: string;
  purpose: OtpPurpose;
  fullName?: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {}

  async sendOtpEmail(
    options: SendOtpEmailOptions,
  ): Promise<{ provider: string; messageId?: string }> {
    const mailFrom = this.configService.get('MAIL_FROM', { infer: true });
    const ownMail = this.configService.get('OWN_MAIL', { infer: true });
    const ownMailPass = this.configService.get('OWN_MAIL_PASS', {
      infer: true,
    });
    const smtpHost = this.configService.get('SMTP_HOST', { infer: true });
    const smtpPort = this.configService.get('SMTP_PORT', { infer: true });
    const smtpSecure = this.configService.get('SMTP_SECURE', { infer: true });
    const resendApiKey = this.configService.get('RESEND_API_KEY', {
      infer: true,
    });

    const isPasswordReset = options.purpose === OtpPurpose.PASSWORD_RESET;
    const subject = isPasswordReset
      ? 'GoalShare — Your Password Reset Code'
      : 'GoalShare — Verify Your Email Address';

    const greeting = options.fullName ? `Hi ${options.fullName},` : 'Hello,';
    const actionLine = isPasswordReset
      ? 'Use the 5-digit code below to reset your GoalShare password:'
      : 'Use the 5-digit verification code below to verify your GoalShare email address:';

    const text = `${greeting}\n\n${actionLine}\n\n${options.otp}\n\nThis code expires in 10 minutes. If you did not request this, you can safely ignore this email.`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #171412;">
        <h2 style="margin: 0 0 12px; color: #F64E0B;">GoalShare</h2>
        <p style="margin: 0 0 12px;">${greeting}</p>
        <p style="margin: 0 0 20px;">${actionLine}</p>
        <div style="font-size: 28px; font-weight: 700; letter-spacing: 8px; padding: 14px 20px; background: #FFF3EE; border: 1px solid #FFE0D4; border-radius: 10px; text-align: center; color: #D63F03;">
          ${options.otp}
        </div>
        <p style="margin: 20px 0 0; font-size: 12px; color: #6B625E;">
          This code expires in 10 minutes. If you did not request this, you can safely ignore this email.
        </p>
      </div>
    `;

    // 1. SMTP delivery via Nodemailer utility (Gmail App Password / Mailtrap / Brevo SMTP)
    if (ownMail && ownMailPass) {
      const fromAddress =
        smtpHost === 'smtp.gmail.com' ? `"GoalShare" <${ownMail}>` : mailFrom;

      const messageId = await emailSender(options.to, html, subject, {
        user: ownMail,
        pass: ownMailPass,
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        from: fromAddress,
        text,
      });

      this.logger.log(
        `Delivered OTP email via SMTP (${smtpHost}) to ${options.to} (purpose=${options.purpose}, id=${messageId})`,
      );
      return { provider: 'smtp', messageId };
    }

    // 2. Resend HTTP API fallback when configured
    if (resendApiKey) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: mailFrom,
          to: [options.to],
          subject,
          text,
          html,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(
          `Resend email delivery failed (${response.status}): ${errorBody}`,
        );
      }

      const body = (await response.json()) as { id?: string };
      this.logger.log(
        `Delivered OTP email via Resend to ${options.to} (purpose=${options.purpose}, id=${body.id ?? 'n/a'})`,
      );
      return { provider: 'resend', messageId: body.id };
    }

    // 3. Local console fallback when no email transport credentials are configured
    this.logger.log(
      `[MAIL:CONSOLE] to=${options.to} purpose=${options.purpose} otp=${options.otp} subject="${subject}"`,
    );
    return { provider: 'console' };
  }
}
