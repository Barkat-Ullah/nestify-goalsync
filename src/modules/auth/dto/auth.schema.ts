import { z } from 'zod';

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .email('Provide a valid email address');

const otpField = z
  .string()
  .trim()
  .regex(/^\d{5}$/, 'OTP must be a 5-digit numeric code');

const passwordField = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must not exceed 128 characters');

export const registerWithOtpSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name must not exceed 100 characters'),
  email: emailField,
  password: passwordField,
  fcmToken: z.string().trim().min(1).optional(),
});

export type RegisterWithOtpInput = z.infer<typeof registerWithOtpSchema>;

export const loginWithOtpSchema = z.object({
  email: emailField,
  password: z.string().min(1, 'Password is required'),
  deviceName: z.string().trim().max(120).optional(),
  deviceType: z.string().trim().max(60).optional(),
  fcmToken: z.string().trim().min(1).optional(),
});

export type LoginWithOtpInput = z.infer<typeof loginWithOtpSchema>;

export const verifyEmailWithOtpSchema = z.object({
  email: emailField,
  otp: otpField,
  deviceName: z.string().trim().max(120).optional(),
  deviceType: z.string().trim().max(60).optional(),
});

export type VerifyEmailWithOtpInput = z.infer<typeof verifyEmailWithOtpSchema>;

export const resendVerificationOtpSchema = z.object({
  email: emailField,
});

export type ResendVerificationOtpInput = z.infer<
  typeof resendVerificationOtpSchema
>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordField,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from current password',
    path: ['newPassword'],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgetPasswordSchema = z.object({
  email: emailField,
});

export type ForgetPasswordInput = z.infer<typeof forgetPasswordSchema>;

export const verifyForgotPassOtpSchema = z.object({
  email: emailField,
  otp: otpField,
});

export type VerifyForgotPassOtpInput = z.infer<
  typeof verifyForgotPassOtpSchema
>;

export const resetPasswordSchema = z
  .object({
    resetToken: z.string().min(1, 'Reset token is required'),
    newPassword: passwordField,
    confirmPassword: z.string().min(1, 'Confirm password is required'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const refreshTokenSchema = z
  .object({
    refreshToken: z.string().min(1).optional(),
  })
  .optional()
  .transform((value) => value ?? {});

export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
