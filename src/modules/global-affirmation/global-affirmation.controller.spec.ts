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
import { GlobalAffirmationController } from './global-affirmation.controller.js';
import { GlobalAffirmationService } from './global-affirmation.service.js';

describe('GlobalAffirmationController', () => {
  let controller: GlobalAffirmationController;

  const globalAffirmationServiceMock = {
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
      controllers: [GlobalAffirmationController],
      providers: [
        {
          provide: GlobalAffirmationService,
          useValue: globalAffirmationServiceMock,
        },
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

    controller = module.get<GlobalAffirmationController>(
      GlobalAffirmationController,
    );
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

    await controller.create({ text: 'I am focused' }, mockUser);
    expect(globalAffirmationServiceMock.create).toHaveBeenCalledWith(
      { text: 'I am focused' },
      'user-1',
    );

    await controller.findAll(query, mockUser);
    expect(globalAffirmationServiceMock.findAll).toHaveBeenCalledWith(
      query,
      'user-1',
      Role.USER,
    );

    await controller.findMine(query, mockUser);
    expect(globalAffirmationServiceMock.findAll).toHaveBeenCalledWith(
      query,
      'user-1',
      Role.USER,
      true,
    );

    await controller.findOne('aff-1', mockUser);
    expect(globalAffirmationServiceMock.findOne).toHaveBeenCalledWith(
      'aff-1',
      'user-1',
      Role.USER,
    );

    await controller.update('aff-1', { text: 'Updated affirmation' }, mockUser);
    expect(globalAffirmationServiceMock.update).toHaveBeenCalledWith(
      'aff-1',
      { text: 'Updated affirmation' },
      'user-1',
      Role.USER,
    );

    await controller.remove('aff-1', mockUser);
    expect(globalAffirmationServiceMock.remove).toHaveBeenCalledWith(
      'aff-1',
      'user-1',
      Role.USER,
    );
  });
});
