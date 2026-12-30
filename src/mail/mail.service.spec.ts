import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OtpPurpose } from '../generated/prisma/client.js';

const { emailSenderMock } = vi.hoisted(() => ({
  emailSenderMock: vi.fn(),
}));

vi.mock('../common/utils/email-sender.util.js', () => ({
  emailSender: emailSenderMock,
  default: emailSenderMock,
}));

import { MailService } from './mail.service.js';

describe('MailService', () => {
  let service: MailService;
  let envValues: Record<string, unknown>;

  const configMock = {
    get: vi.fn((key: string) => envValues[key]),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    envValues = {
      MAIL_FROM: 'GoalShare <no-reply@goalshare.app>',
      OWN_MAIL: undefined,
      OWN_MAIL_PASS: undefined,
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      RESEND_API_KEY: undefined,
    };
    emailSenderMock.mockResolvedValue('<smtp-msg-1@gmail.com>');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailService,
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile();

    service = module.get<MailService>(MailService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends OTP email via SMTP emailSender when OWN_MAIL and OWN_MAIL_PASS are configured', async () => {
    envValues.OWN_MAIL = 'sender@gmail.com';
    envValues.OWN_MAIL_PASS = 'abcd efgh ijkl mnop';

    const result = await service.sendOtpEmail({
      to: 'temp@tempmail.org',
      otp: '12345',
      purpose: OtpPurpose.EMAIL_VERIFICATION,
      fullName: 'Rakib',
    });

    expect(result).toEqual({
      provider: 'smtp',
      messageId: '<smtp-msg-1@gmail.com>',
    });
    expect(emailSenderMock).toHaveBeenCalledWith(
      'temp@tempmail.org',
      expect.stringContaining('12345'),
      'GoalShare — Verify Your Email Address',
      expect.objectContaining({
        user: 'sender@gmail.com',
        pass: 'abcd efgh ijkl mnop',
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        from: '"GoalShare" <sender@gmail.com>',
      }),
    );
  });

  it('falls back to console provider when no SMTP or Resend credentials are configured', async () => {
    const result = await service.sendOtpEmail({
      to: 'test@example.com',
      otp: '54321',
      purpose: OtpPurpose.EMAIL_VERIFICATION,
      fullName: 'Rakib',
    });

    expect(result).toEqual({ provider: 'console' });
    expect(emailSenderMock).not.toHaveBeenCalled();
  });

  it('sends OTP email via Resend API when RESEND_API_KEY is set and SMTP is not', async () => {
    envValues.RESEND_API_KEY = 're_test_123456';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: 'email_123' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await service.sendOtpEmail({
      to: 'test@example.com',
      otp: '98765',
      purpose: OtpPurpose.PASSWORD_RESET,
    });

    expect(result).toEqual({ provider: 'resend', messageId: 'email_123' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
      }),
    );
  });

  it('throws error when Resend API responds with non-OK status', async () => {
    envValues.RESEND_API_KEY = 're_test_123456';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      text: vi.fn().mockResolvedValue('Invalid sender'),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      service.sendOtpEmail({
        to: 'test@example.com',
        otp: '98765',
        purpose: OtpPurpose.EMAIL_VERIFICATION,
      }),
    ).rejects.toThrow('Resend email delivery failed (422): Invalid sender');
  });
});
