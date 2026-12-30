import type { OtpPurpose } from '../generated/prisma/client.js';

export const OTP_EMAIL_QUEUE = 'send-otp-email';

export interface OtpEmailJobPayload {
  otpRecordId: string;
  userId: string;
  email: string;
  fullName?: string;
  otp: string;
  purpose: OtpPurpose;
}
