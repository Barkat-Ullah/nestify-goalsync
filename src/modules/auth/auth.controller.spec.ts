import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
} from '../../common/index.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

describe('AuthController', () => {
  let controller: AuthController;

  const authServiceMock = {
    registerWithOtpIntoDB: vi.fn(),
    verifyEmailWithOtp: vi.fn(),
    resendVerificationWithOtp: vi.fn(),
    loginWithOtpFromDB: vi.fn(),
    changePassword: vi.fn(),
    forgetPassword: vi.fn(),
    verifyForgotPassOtp: vi.fn(),
    resetPassword: vi.fn(),
    refreshtoken: vi.fn(),
    logutUser: vi.fn(),
  };

  const configMock = {
    get: vi.fn().mockReturnValue('test'),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authServiceMock },
        { provide: ConfigService, useValue: configMock },
      ],
    })
      .overrideGuard(ApiKeyGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ApiAccessTokenGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
