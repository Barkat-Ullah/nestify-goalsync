import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
} from '../../common/index.js';
import { UserController } from './user.controller.js';
import { UserService } from './user.service.js';

describe('UserController', () => {
  let controller: UserController;

  const userServiceMock = {
    getAllUsersFromDB: vi.fn(),
    getMyProfileFromDB: vi.fn(),
    getUserDetailsFromDB: vi.fn(),
    updateMyProfileIntoDB: vi.fn(),
    getAllUnApproveUser: vi.fn(),
    updateUserStatus: vi.fn(),
    updateUserApproval: vi.fn(),
    softDeleteUserIntoDB: vi.fn(),
    hardDeleteUserIntoDB: vi.fn(),
    updateUserIntoDb: vi.fn(),
    updateProfileImg: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
      providers: [{ provide: UserService, useValue: userServiceMock }],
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

    controller = module.get<UserController>(UserController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
