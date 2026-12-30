import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import {
  CurrentUser,
  Protected,
  Public,
  type JwtPayload,
} from '../../common/index.js';
import type { EnvConfig } from '../../config/env.schema.js';
import { AuthService, type RequestSessionMeta } from './auth.service.js';
import {
  changePasswordSchema,
  forgetPasswordSchema,
  loginWithOtpSchema,
  refreshTokenSchema,
  registerWithOtpSchema,
  resendVerificationOtpSchema,
  resetPasswordSchema,
  verifyEmailWithOtpSchema,
  verifyForgotPassOtpSchema,
  type ChangePasswordInput,
  type ForgetPasswordInput,
  type LoginWithOtpInput,
  type RefreshTokenInput,
  type RegisterWithOtpInput,
  type ResendVerificationOtpInput,
  type ResetPasswordInput,
  type VerifyEmailWithOtpInput,
  type VerifyForgotPassOtpInput,
} from './dto/auth.schema.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  registerWithOtpIntoDB(
    @Body({ schema: registerWithOtpSchema }) body: RegisterWithOtpInput,
  ) {
    return this.authService.registerWithOtpIntoDB(body);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmailWithOtp(
    @Body({ schema: verifyEmailWithOtpSchema }) body: VerifyEmailWithOtpInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyEmailWithOtp(
      body,
      this.extractRequestMeta(req),
    );
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  resendVerificationWithOtp(
    @Body({ schema: resendVerificationOtpSchema })
    body: ResendVerificationOtpInput,
  ) {
    return this.authService.resendVerificationWithOtp(body);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async loginWithOtpFromDB(
    @Body({ schema: loginWithOtpSchema }) body: LoginWithOtpInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.loginWithOtpFromDB(
      body,
      this.extractRequestMeta(req),
    );

    if ('accessToken' in result && result.accessToken && result.refreshToken) {
      this.setAuthCookies(res, result.accessToken, result.refreshToken);
    }

    return result;
  }

  @Protected()
  @Patch('change-password')
  @HttpCode(HttpStatus.OK)
  changePassword(
    @CurrentUser() user: JwtPayload,
    @Body({ schema: changePasswordSchema }) body: ChangePasswordInput,
  ) {
    return this.authService.changePassword(user.sub, body, user.sessionId);
  }

  @Public()
  @Post('forget-password')
  @HttpCode(HttpStatus.OK)
  forgetPassword(
    @Body({ schema: forgetPasswordSchema }) body: ForgetPasswordInput,
  ) {
    return this.authService.forgetPassword(body);
  }

  @Public()
  @Post('verify-forgot-otp')
  @HttpCode(HttpStatus.OK)
  verifyForgotPassOtp(
    @Body({ schema: verifyForgotPassOtpSchema }) body: VerifyForgotPassOtpInput,
  ) {
    return this.authService.verifyForgotPassOtp(body);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body({ schema: resetPasswordSchema }) body: ResetPasswordInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.resetPassword(body);
    this.clearAuthCookies(res);
    return result;
  }

  @Public()
  @Post('refresh-token')
  @HttpCode(HttpStatus.OK)
  async refreshtoken(
    @Body({ schema: refreshTokenSchema }) body: RefreshTokenInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, string> | undefined;
    const rawRefreshToken = body.refreshToken ?? cookies?.refreshToken ?? '';

    const result = await this.authService.refreshtoken(
      rawRefreshToken,
      this.extractRequestMeta(req),
    );
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Protected()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logutUser(
    @CurrentUser() user: JwtPayload,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, string> | undefined;
    const result = await this.authService.logutUser(
      user.sub,
      user.sessionId,
      cookies?.refreshToken,
    );
    this.clearAuthCookies(res);
    return result;
  }

  // ---------------------------------------------------------------------------
  // Cookie & request helpers
  // ---------------------------------------------------------------------------

  private extractRequestMeta(req: Request): RequestSessionMeta {
    return {
      ipAddress: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    };
  }

  private getBaseCookieOptions(): CookieOptions {
    const isProduction =
      this.configService.get('NODE_ENV', { infer: true }) === 'production';

    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
      path: '/',
    };
  }

  private setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string,
  ): void {
    const base = this.getBaseCookieOptions();

    res.cookie('accessToken', accessToken, {
      ...base,
      maxAge: 15 * 60 * 1000, // 15 minutes
    });

    res.cookie('refreshToken', refreshToken, {
      ...base,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });
  }

  private clearAuthCookies(res: Response): void {
    const base = this.getBaseCookieOptions();
    res.clearCookie('accessToken', base);
    res.clearCookie('refreshToken', base);
  }
}
