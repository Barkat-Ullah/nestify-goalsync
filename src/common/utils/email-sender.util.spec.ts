import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendMailMock, closeMock, createTransportMock } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const close = vi.fn();
  const createTransport = vi.fn(() => ({
    sendMail,
    close,
  }));
  return {
    sendMailMock: sendMail,
    closeMock: close,
    createTransportMock: createTransport,
  };
});

vi.mock('nodemailer', () => ({
  default: {
    createTransport: createTransportMock,
  },
}));

import { emailSender } from './email-sender.util.js';

describe('emailSender', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendMailMock.mockResolvedValue({ messageId: '<msg-123@gmail.com>' });
  });

  it('sends email via Gmail SMTP, trims App Password spaces, and closes transport', async () => {
    const messageId = await emailSender(
      'recipient@tempmail.org',
      '<p>OTP: 12345</p>',
      'Verify Email',
      {
        user: 'sender@gmail.com',
        pass: 'abcd efgh ijkl mnop',
      },
    );

    expect(messageId).toBe('<msg-123@gmail.com>');
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        auth: {
          user: 'sender@gmail.com',
          pass: 'abcdefghijklmnop',
        },
      }),
    );
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"GoalShare" <sender@gmail.com>',
        to: 'recipient@tempmail.org',
        subject: 'Verify Email',
        html: '<p>OTP: 12345</p>',
      }),
    );
    expect(closeMock).toHaveBeenCalledTimes(1);
  });

  it('throws when credentials are missing', async () => {
    await expect(
      emailSender('to@example.com', '<p>Hi</p>', 'Test', {
        user: '',
        pass: '',
      }),
    ).rejects.toThrow('Email credentials are missing');
  });

  it('closes transport and throws descriptive error on SMTP failure', async () => {
    sendMailMock.mockRejectedValue(new Error('Invalid login'));

    await expect(
      emailSender('to@example.com', '<p>Hi</p>', 'Test', {
        user: 'sender@gmail.com',
        pass: 'secretpass',
      }),
    ).rejects.toThrow(
      'Failed to send email via SMTP (smtp.gmail.com:587): Invalid login',
    );
    expect(closeMock).toHaveBeenCalledTimes(1);
  });
});
