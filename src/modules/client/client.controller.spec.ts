import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
  type JwtPayload,
} from '../../common/index.js';
import { ClientStatus, Role } from '../../generated/prisma/client.js';
import { ClientController } from './client.controller.js';
import { ClientService } from './client.service.js';

describe('ClientController', () => {
  let controller: ClientController;

  const clientServiceMock = {
    addClient: vi.fn(),
    findAll: vi.fn(),
    getAllClientsByGoalId: vi.fn(),
    getClientById: vi.fn(),
    updateClient: vi.fn(),
    updateClientTimeSpent: vi.fn(),
    updateClientStatus: vi.fn(),
    removeClient: vi.fn(),
  };

  const mockUser: JwtPayload = {
    sub: 'user-1',
    email: 'user@example.com',
    role: Role.USER,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      controllers: [ClientController],
      providers: [{ provide: ClientService, useValue: clientServiceMock }],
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

    controller = module.get<ClientController>(ClientController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates client CRUD, timeSpent, status, and goal-scoped queries to service', async () => {
    const query = {
      page: 1,
      limit: 20,
      sortBy: 'createdAt' as const,
      sortOrder: 'desc' as const,
    };

    await controller.addClient({ fullName: 'John Doe' }, mockUser);
    expect(clientServiceMock.addClient).toHaveBeenCalledWith(
      'user-1',
      Role.USER,
      { fullName: 'John Doe' },
    );

    await controller.getAllClientsByGoalId('goal-1', query, mockUser);
    expect(clientServiceMock.getAllClientsByGoalId).toHaveBeenCalledWith(
      'goal-1',
      query,
      'user-1',
      Role.USER,
    );

    await controller.updateClientTimeSpent(
      'client-1',
      { mode: 'increment', seconds: 600 },
      mockUser,
    );
    expect(clientServiceMock.updateClientTimeSpent).toHaveBeenCalledWith(
      'client-1',
      { mode: 'increment', seconds: 600 },
      'user-1',
      Role.USER,
    );

    await controller.updateClientStatus(
      'client-1',
      { status: ClientStatus.COMPLETED },
      mockUser,
    );
    expect(clientServiceMock.updateClientStatus).toHaveBeenCalledWith(
      'client-1',
      { status: ClientStatus.COMPLETED },
      'user-1',
      Role.USER,
    );
  });
});
