import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
} from '../../common/index.js';
import { VissonController } from './visson.controller.js';
import { VissonService } from './visson.service.js';

describe('VissonController', () => {
  let controller: VissonController;

  const vissonServiceMock = {
    createVisionBoard: vi.fn(),
    getMyVisionBoards: vi.fn(),
    getVisionBoardById: vi.fn(),
    updateVisionBoard: vi.fn(),
    deleteVisionBoard: vi.fn(),
    getMyVisionMission: vi.fn(),
    upsertMyVisionMission: vi.fn(),
    deleteMyVisionMission: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [VissonController],
      providers: [{ provide: VissonService, useValue: vissonServiceMock }],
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

    controller = module.get<VissonController>(VissonController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
