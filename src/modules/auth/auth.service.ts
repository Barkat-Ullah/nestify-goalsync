import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import {
  generateNumericOtp,
  hashPassword,
  safeCompareStrings,
  sha256Hex,
  verifyPassword,
  type JwtPayload,
} from '../../common/index.js';
import type { EnvConfig } from '../../config/env.schema.js';
import {
  ApprovalStatus,
  OtpDeliveryStatus,
  OtpPurpose,
  UserStatus,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PgBossService } from '../../queue/pg-boss.service.js';
import type {
  ChangePasswordInput,
  ForgetPasswordInput,
  LoginWithOtpInput,
  RegisterWithOtpInput,
  ResendVerificationOtpInput,
  ResetPasswordInput,
  VerifyEmailWithOtpInput,
  VerifyForgotPassOtpInput,
} from './dto/auth.schema.js';

export interface RequestSessionMeta {
  ipAddress?: string;
  userAgent?: string;
  deviceName?: string;
  deviceType?: string;
}

interface ResetTokenPayload {
  sub: string;
  email: string;
  purpose: 'PASSWORD_RESET';
}

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds

export const SAFE_AUTH_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  bio: true,
  industry: true,
  businessType: true,
  profession: true,
  city: true,
  fullAddress: true,
  phone: true,
  avatarUrl: true,
  coverImageUrl: true,
  role: true,
  status: true,
  approvalStatus: true,
  isApproved: true,
  approvedAt: true,
  isEmailVerified: true,
  onboardingCompleted: true,
  trialStartsAt: true,
  trialEndsAt: true,
  currentStreak: true,
  longestStreak: true,
  isOnline: true,
  lastSeenAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly pgBossService: PgBossService,
  ) {}

  async registerWithOtpIntoDB(payload: RegisterWithOtpInput) {
    const email = payload.email.trim().toLowerCase();

    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, deletedAt: true },
    });

    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await hashPassword(payload.password);

    // New users start unapproved; their 3-month free trial starts when admin approves.
    const user = await this.prisma.user.create({
      data: {
        email,
        fullName: payload.fullName.trim(),
        passwordHash,
        fcmToken: payload.fcmToken,
        approvalStatus: ApprovalStatus.PENDING,
        isApproved: false,
        trialStartsAt: null,
        trialEndsAt: null,
      },
      select: SAFE_AUTH_USER_SELECT,
    });

    const { otp, jobId } = await this.issueAndEnqueueOtp(
      user.id,
      user.email,
      OtpPurpose.EMAIL_VERIFICATION,
      user.fullName,
    );

    return {
      message:
        'Registration successful. Please verify your email with the 5-digit OTP. Admin approval is required before full dashboard access.',
      isApproved: user.isApproved,
      approvalStatus: user.approvalStatus,
      otpJobId: jobId,
      user,
      ...(this.isDevMode() ? { devOtp: otp } : {}),
    };
  }

  async verifyEmailWithOtp(
    payload: VerifyEmailWithOtpInput,
    meta: RequestSessionMeta = {},
  ) {
    const email = payload.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: SAFE_AUTH_USER_SELECT,
    });

    if (!user) {
      throw new NotFoundException('Account not found');
    }

    this.assertAccountAccessible(user.status);

    await this.consumeValidOtp(
      user.id,
      payload.otp,
      OtpPurpose.EMAIL_VERIFICATION,
    );

    const verifiedUser = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        isEmailVerified: true,
        isOnline: true,
        lastSeenAt: new Date(),
      },
      select: SAFE_AUTH_USER_SELECT,
    });

    const tokens = await this.createSessionTokens(
      verifiedUser.id,
      verifiedUser.email,
      verifiedUser.role,
      {
        ...meta,
        deviceName: payload.deviceName ?? meta.deviceName,
        deviceType: payload.deviceType ?? meta.deviceType,
      },
    );

    return {
      message: verifiedUser.isApproved
        ? 'Email verified successfully'
        : 'Email verified successfully. Waiting for admin approval.',
      isApproved: verifiedUser.isApproved,
      approvalStatus: verifiedUser.approvalStatus,
      requiresApproval: !verifiedUser.isApproved,
      user: verifiedUser,
      ...tokens,
    };
  }

  async resendVerificationWithOtp(payload: ResendVerificationOtpInput) {
    const email = payload.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        isEmailVerified: true,
      },
    });

    if (!user) {
      throw new NotFoundException('Account not found');
    }

    this.assertAccountAccessible(user.status);

    if (user.isEmailVerified) {
      throw new BadRequestException('Email is already verified');
    }

    await this.assertResendCooldown(user.id, OtpPurpose.EMAIL_VERIFICATION);

    const { otp, jobId } = await this.issueAndEnqueueOtp(
      user.id,
      user.email,
      OtpPurpose.EMAIL_VERIFICATION,
      user.fullName,
    );

    return {
      message: 'A new 5-digit verification OTP has been queued for delivery.',
      otpJobId: jobId,
      ...(this.isDevMode() ? { devOtp: otp } : {}),
    };
  }

  async loginWithOtpFromDB(
    payload: LoginWithOtpInput,
    meta: RequestSessionMeta = {},
  ) {
    const email = payload.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: {
        ...SAFE_AUTH_USER_SELECT,
        passwordHash: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const validPassword = await verifyPassword(
      payload.password,
      user.passwordHash,
    );
    if (!validPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    this.assertAccountAccessible(user.status);

    // If email is not yet verified, queue a fresh verification OTP in background
    if (!user.isEmailVerified) {
      const { otp, jobId } = await this.issueAndEnqueueOtp(
        user.id,
        user.email,
        OtpPurpose.EMAIL_VERIFICATION,
        user.fullName,
      );

      return {
        requiresVerification: true,
        isApproved: user.isApproved,
        approvalStatus: user.approvalStatus,
        requiresApproval: !user.isApproved,
        email: user.email,
        otpJobId: jobId,
        message:
          'Email is not verified yet. A new 5-digit verification OTP has been sent.',
        ...(this.isDevMode() ? { devOtp: otp } : {}),
      };
    }

    const updatedUser = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        isOnline: true,
        lastSeenAt: new Date(),
        ...(payload.fcmToken ? { fcmToken: payload.fcmToken } : {}),
      },
      select: SAFE_AUTH_USER_SELECT,
    });

    const tokens = await this.createSessionTokens(
      updatedUser.id,
      updatedUser.email,
      updatedUser.role,
      {
        ...meta,
        deviceName: payload.deviceName ?? meta.deviceName,
        deviceType: payload.deviceType ?? meta.deviceType,
      },
    );

    return {
      requiresVerification: false,
      isApproved: updatedUser.isApproved,
      approvalStatus: updatedUser.approvalStatus,
      requiresApproval: !updatedUser.isApproved,
      message: updatedUser.isApproved
        ? 'Login successful'
        : 'Login successful. Waiting for admin approval.',
      user: updatedUser,
      ...tokens,
    };
  }

  async changePassword(
    userId: string,
    payload: ChangePasswordInput,
    currentSessionId?: string,
  ) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, passwordHash: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const validCurrent = await verifyPassword(
      payload.currentPassword,
      user.passwordHash,
    );
    if (!validCurrent) {
      throw new BadRequestException('Current password is incorrect');
    }

    const newPasswordHash = await hashPassword(payload.newPassword);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: newPasswordHash },
      }),
      this.prisma.userSession.updateMany({
        where: {
          userId: user.id,
          revokedAt: null,
          ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
        },
        data: { revokedAt: new Date() },
      }),
    ]);

    return {
      message: 'Password changed successfully',
    };
  }

  async forgetPassword(payload: ForgetPasswordInput) {
    const email = payload.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true, email: true, fullName: true, status: true },
    });

    // Generic message prevents account enumeration when email does not exist
    if (
      !user ||
      user.status === UserStatus.SUSPENDED ||
      user.status === UserStatus.BLOCKED
    ) {
      return {
        message:
          'If an active account exists for this email, a 5-digit reset code has been sent.',
      };
    }

    await this.assertResendCooldown(user.id, OtpPurpose.PASSWORD_RESET);
    const { otp, jobId } = await this.issueAndEnqueueOtp(
      user.id,
      user.email,
      OtpPurpose.PASSWORD_RESET,
      user.fullName,
    );

    return {
      message:
        'If an active account exists for this email, a 5-digit reset code has been sent.',
      otpJobId: jobId,
      ...(this.isDevMode() ? { devOtp: otp } : {}),
    };
  }

  async verifyForgotPassOtp(payload: VerifyForgotPassOtpInput) {
    const email = payload.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true, email: true, status: true },
    });

    if (!user) {
      throw new BadRequestException('Invalid or expired reset code');
    }

    this.assertAccountAccessible(user.status);

    await this.consumeValidOtp(
      user.id,
      payload.otp,
      OtpPurpose.PASSWORD_RESET,
    );

    const jwtSecret = this.configService.get('JWT_SECRET', { infer: true });
    const resetToken = jwt.sign(
      {
        sub: user.id,
        email: user.email,
        purpose: 'PASSWORD_RESET',
      } satisfies ResetTokenPayload,
      jwtSecret,
      { expiresIn: '10m' },
    );

    return {
      message: 'Reset code verified. You may now set a new password.',
      resetToken,
    };
  }

  async resetPassword(payload: ResetPasswordInput) {
    const jwtSecret = this.configService.get('JWT_SECRET', { infer: true });

    let decoded: ResetTokenPayload;
    try {
      decoded = jwt.verify(payload.resetToken, jwtSecret) as ResetTokenPayload;
    } catch {
      throw new UnauthorizedException('Invalid or expired password reset token');
    }

    if (decoded.purpose !== 'PASSWORD_RESET' || !decoded.sub) {
      throw new UnauthorizedException('Invalid password reset token');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: decoded.sub, deletedAt: null },
      select: { id: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const passwordHash = await hashPassword(payload.newPassword);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      this.prisma.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return {
      message: 'Password reset successful. Please log in with your new password.',
    };
  }

  async refreshtoken(rawRefreshToken: string, meta: RequestSessionMeta = {}) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token is missing');
    }

    const refreshSecret = this.configService.get('JWT_REFRESH_SECRET', {
      infer: true,
    });

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(rawRefreshToken, refreshSecret) as JwtPayload;
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const tokenHash = sha256Hex(rawRefreshToken);
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: {
        user: {
          select: SAFE_AUTH_USER_SELECT,
        },
      },
    });

    if (!session || session.userId !== decoded.sub) {
      throw new UnauthorizedException('Session not found or token invalid');
    }

    // Reuse detection: if a revoked refresh token is presented, revoke all sessions for safety
    if (session.revokedAt) {
      await this.prisma.userSession.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException(
        'Refresh token reuse detected. Please log in again.',
      );
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.prisma.userSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Session expired. Please log in again.');
    }

    this.assertAccountAccessible(session.user.status);

    // Rotate refresh token in place
    const nextTokens = this.signTokenPair(
      session.user.id,
      session.user.email,
      session.user.role,
      session.id,
    );

    const refreshExpiresAt = this.computeRefreshExpiry();

    await this.prisma.userSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: sha256Hex(nextTokens.refreshToken),
        expiresAt: refreshExpiresAt,
        ipAddress: meta.ipAddress ?? session.ipAddress,
        userAgent: meta.userAgent ?? session.userAgent,
      },
    });

    return {
      message: 'Token refreshed successfully',
      isApproved: session.user.isApproved,
      approvalStatus: session.user.approvalStatus,
      user: session.user,
      ...nextTokens,
    };
  }

  async logutUser(
    userId: string,
    sessionId?: string,
    rawRefreshToken?: string,
  ) {
    const now = new Date();

    if (sessionId) {
      await this.prisma.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { revokedAt: now },
      });
    } else if (rawRefreshToken) {
      await this.prisma.userSession.updateMany({
        where: {
          userId,
          refreshTokenHash: sha256Hex(rawRefreshToken),
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
    } else {
      await this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    await this.prisma.user.updateMany({
      where: { id: userId },
      data: { isOnline: false, lastSeenAt: now },
    });

    return {
      message: 'Logged out successfully',
    };
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private isDevMode(): boolean {
    return (
      this.configService.get('NODE_ENV', { infer: true }) !== 'production'
    );
  }

  private assertAccountAccessible(status: UserStatus): void {
    if (status === UserStatus.SUSPENDED) {
      throw new ForbiddenException(
        'Your account has been suspended. Please contact support.',
      );
    }
    if (status === UserStatus.BLOCKED) {
      throw new ForbiddenException(
        'Your account has been blocked. Please contact support.',
      );
    }
  }

  private async assertResendCooldown(
    userId: string,
    purpose: OtpPurpose,
  ): Promise<void> {
    const latest = await this.prisma.otpVerification.findFirst({
      where: { userId, purpose },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    if (
      latest &&
      Date.now() - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS
    ) {
      const waitSeconds = Math.ceil(
        (OTP_RESEND_COOLDOWN_MS - (Date.now() - latest.createdAt.getTime())) /
          1000,
      );
      throw new HttpException(
        `Please wait ${waitSeconds} seconds before requesting another OTP`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async issueAndEnqueueOtp(
    userId: string,
    email: string,
    purpose: OtpPurpose,
    fullName?: string,
  ): Promise<{ otp: string; jobId: string | null }> {
    const otp = generateNumericOtp(5);
    const codeHash = sha256Hex(otp);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    const [, otpRecord] = await this.prisma.$transaction([
      this.prisma.otpVerification.updateMany({
        where: { userId, purpose, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      this.prisma.otpVerification.create({
        data: {
          userId,
          email,
          codeHash,
          purpose,
          deliveryStatus: OtpDeliveryStatus.QUEUED,
          expiresAt,
        },
        select: { id: true },
      }),
    ]);

    const jobId = await this.pgBossService.enqueueOtpEmail({
      otpRecordId: otpRecord.id,
      userId,
      email,
      fullName,
      otp,
      purpose,
    });

    if (this.isDevMode()) {
      this.logger.log(
        `[OTP:QUEUED] purpose=${purpose} email=${email} jobId=${jobId ?? 'inline'}`,
      );
    }

    return { otp, jobId };
  }

  private async consumeValidOtp(
    userId: string,
    otp: string,
    purpose: OtpPurpose,
  ): Promise<void> {
    const record = await this.prisma.otpVerification.findFirst({
      where: {
        userId,
        purpose,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new BadRequestException('OTP is invalid or has expired');
    }

    const providedHash = sha256Hex(otp.trim());
    if (!safeCompareStrings(providedHash, record.codeHash)) {
      throw new BadRequestException('Invalid OTP code');
    }

    await this.prisma.otpVerification.update({
      where: { id: record.id },
      data: { consumedAt: new Date() },
    });
  }

  private async createSessionTokens(
    userId: string,
    email: string,
    role: JwtPayload['role'],
    meta: RequestSessionMeta,
  ) {
    const sessionId = randomUUID();
    const tokens = this.signTokenPair(userId, email, role, sessionId);

    await this.prisma.userSession.create({
      data: {
        id: sessionId,
        userId,
        refreshTokenHash: sha256Hex(tokens.refreshToken),
        deviceName: meta.deviceName,
        deviceType: meta.deviceType,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt: this.computeRefreshExpiry(),
      },
    });

    return tokens;
  }

  private signTokenPair(
    userId: string,
    email: string,
    role: JwtPayload['role'],
    sessionId: string,
  ) {
    const jwtSecret = this.configService.get('JWT_SECRET', { infer: true });
    const jwtExpiresIn = this.configService.get('JWT_EXPIRES_IN', {
      infer: true,
    });
    const refreshSecret = this.configService.get('JWT_REFRESH_SECRET', {
      infer: true,
    });
    const refreshExpiresIn = this.configService.get('JWT_REFRESH_EXPIRES_IN', {
      infer: true,
    });

    const payload: JwtPayload = {
      sub: userId,
      email,
      role,
      sessionId,
    };

    const accessToken = jwt.sign(payload, jwtSecret, {
      expiresIn: jwtExpiresIn as SignOptions['expiresIn'],
    });

    const refreshToken = jwt.sign(payload, refreshSecret, {
      expiresIn: refreshExpiresIn as SignOptions['expiresIn'],
    });

    return { accessToken, refreshToken };
  }

  private computeRefreshExpiry(): Date {
    return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  }
}
