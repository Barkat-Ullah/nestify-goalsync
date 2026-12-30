import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
  type JwtPayload,
} from '../../common/index.js';
import { Role } from '../../generated/prisma/client.js';
import { GlobalMyWhyController } from './global-my-why.controller.js';
import { GlobalMyWhyService } from './global-my-why.service.js';

describe('GlobalMyWhyController', () => {
  let controller: GlobalMyWhyController;

  const globalMyWhyServiceMock = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };

  const mockUser: JwtPayload = {
    sub: 'user-1',
    email: 'user@example.com',
    role: Role.USER,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      controllers: [GlobalMyWhyController],
      providers: [
        { provide: GlobalMyWhyService, useValue: globalMyWhyServiceMock },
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

    controller = module.get<GlobalMyWhyController>(GlobalMyWhyController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates create, findAll, findMine, findOne, update, and remove to service', async () => {
    const query = {
      page: 1,
      limit: 10,
      sortBy: 'createdAt' as const,
      sortOrder: 'desc' as const,
    };

    await controller.create({ text: 'My why' }, mockUser);
    expect(globalMyWhyServiceMock.create).toHaveBeenCalledWith(
      { text: 'My why' },
      'user-1',
    );

    await controller.findAll(query, mockUser);
    expect(globalMyWhyServiceMock.findAll).toHaveBeenCalledWith(
      query,
      'user-1',
      Role.USER,
    );

    await controller.findMine(query, mockUser);
    expect(globalMyWhyServiceMock.findAll).toHaveBeenCalledWith(
      query,
      'user-1',
      Role.USER,
      true,
    );

    await controller.findOne('why-1', mockUser);
    expect(globalMyWhyServiceMock.findOne).toHaveBeenCalledWith(
      'why-1',
      'user-1',
      Role.USER,
    );

    await controller.update('why-1', { text: 'Updated why' }, mockUser);
    expect(globalMyWhyServiceMock.update).toHaveBeenCalledWith(
      'why-1',
      { text: 'Updated why' },
      'user-1',
      Role.USER,
    );

    await controller.remove('why-1', mockUser);
    expect(globalMyWhyServiceMock.remove).toHaveBeenCalledWith(
      'why-1',
      'user-1',
      Role.USER,
    );
  });
});
