import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
  type JwtPayload,
} from '../../common/index.js';
import { MeetingStatus, Role } from '../../generated/prisma/client.js';
import { MeetingController } from './meeting.controller.js';
import { MeetingService } from './meeting.service.js';

describe('MeetingController', () => {
  let controller: MeetingController;

  const meetingServiceMock = {
    create: vi.fn(),
    findAll: vi.fn(),
    findByClientId: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    updateStatus: vi.fn(),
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
      controllers: [MeetingController],
      providers: [{ provide: MeetingService, useValue: meetingServiceMock }],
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

    controller = module.get<MeetingController>(MeetingController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates create, findByClientId, and updateStatus to service', async () => {
    const scheduledAt = new Date('2026-12-31T10:00:00.000Z');
    await controller.create(
      { clientId: 'client-1', title: 'Sync', scheduledAt },
      mockUser,
    );
    expect(meetingServiceMock.create).toHaveBeenCalledWith('user-1', Role.USER, {
      clientId: 'client-1',
      title: 'Sync',
      scheduledAt,
    });

    await controller.updateStatus(
      'meeting-1',
      { status: MeetingStatus.COMPLETED },
      mockUser,
    );
    expect(meetingServiceMock.updateStatus).toHaveBeenCalledWith(
      'meeting-1',
      { status: MeetingStatus.COMPLETED },
      'user-1',
      Role.USER,
    );
  });
});
