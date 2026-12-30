import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CloudinaryService,
  type UploadedFilePayload,
} from '../../shared/upload/index.js';
import { VissonService } from './visson.service.js';

function createImageFile(name = 'dream-house.png'): UploadedFilePayload {
  const buffer = Buffer.from('sample-image');
  return {
    fieldname: 'image',
    originalname: name,
    encoding: '7bit',
    mimetype: 'image/png',
    size: buffer.length,
    buffer,
  };
}

describe('VissonService', () => {
  let service: VissonService;

  const prismaMock = {
    visionBoard: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    visionMission: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  const cloudinaryMock = {
    uploadFile: vi.fn(),
    uploadMany: vi.fn(),
    deleteFile: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    cloudinaryMock.deleteFile.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VissonService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: CloudinaryService, useValue: cloudinaryMock },
      ],
    }).compile();

    service = module.get<VissonService>(VissonService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('rejects createVisionBoard when no image files are provided', async () => {
    await expect(
      service.createVisionBoard('user-1', {}, []),
    ).rejects.toThrow(BadRequestException);
  });

  it('uploads image to Cloudinary and creates VisionBoard linked to userId', async () => {
    cloudinaryMock.uploadMany.mockResolvedValue([
      {
        url: 'https://res.cloudinary.com/demo/image/upload/v1/dream-house.png',
        publicId: 'goalshare/vision-boards/user-1/dream-house',
        resourceType: 'image',
      },
    ]);
    prismaMock.visionBoard.create.mockResolvedValue({
      id: 'vb-1',
      userId: 'user-1',
      title: 'Dream House',
      description: 'By the lake',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/dream-house.png',
      imagePublicId: 'goalshare/vision-boards/user-1/dream-house',
      targetYear: 2027,
      targetDate: new Date('2027-12-31T00:00:00.000Z'),
    });

    const result = await service.createVisionBoard(
      'user-1',
      {
        title: 'Dream House',
        description: 'By the lake',
        targetDate: '2027-12-31',
      },
      [createImageFile()],
    );

    expect(cloudinaryMock.uploadMany).toHaveBeenCalledWith(
      expect.any(Array),
      'image',
      'vision-boards/user-1',
    );
    expect(result.count).toBe(1);
    expect(result.item?.targetYear).toBe(2027);
  });

  it('forbids accessing another user vision board item for non-ADMIN', async () => {
    prismaMock.visionBoard.findUnique.mockResolvedValue({
      id: 'vb-1',
      userId: 'owner-user',
      title: 'Private Vision',
    });

    await expect(
      service.getVisionBoardById('vb-1', 'other-user', Role.USER),
    ).rejects.toThrow(ForbiddenException);
  });

  it('replaces image on Cloudinary and removes old asset on updateVisionBoard', async () => {
    prismaMock.visionBoard.findUnique.mockResolvedValue({
      id: 'vb-1',
      userId: 'user-1',
      title: 'Old Title',
      imageUrl: 'https://res.cloudinary.com/demo/old.png',
      imagePublicId: 'goalshare/vision-boards/user-1/old',
      targetYear: 2026,
    });
    cloudinaryMock.uploadFile.mockResolvedValue({
      url: 'https://res.cloudinary.com/demo/new.png',
      publicId: 'goalshare/vision-boards/user-1/new',
      resourceType: 'image',
    });
    prismaMock.visionBoard.update.mockResolvedValue({
      id: 'vb-1',
      userId: 'user-1',
      title: 'New Title',
      imageUrl: 'https://res.cloudinary.com/demo/new.png',
      imagePublicId: 'goalshare/vision-boards/user-1/new',
      targetYear: 2026,
    });

    const updated = await service.updateVisionBoard(
      'vb-1',
      'user-1',
      Role.USER,
      { title: 'New Title' },
      createImageFile('new.png'),
    );

    expect(updated.imageUrl).toBe('https://res.cloudinary.com/demo/new.png');
    expect(cloudinaryMock.deleteFile).toHaveBeenCalledWith(
      'goalshare/vision-boards/user-1/old',
    );
  });

  it('deletes vision board item and cleans up Cloudinary asset', async () => {
    prismaMock.visionBoard.findUnique.mockResolvedValue({
      id: 'vb-1',
      userId: 'user-1',
      title: 'Goal',
      imagePublicId: 'goalshare/vision-boards/user-1/old',
    });
    prismaMock.visionBoard.delete.mockResolvedValue({ id: 'vb-1' });

    const res = await service.deleteVisionBoard('vb-1', 'user-1', Role.USER);

    expect(res.deletedId).toBe('vb-1');
    expect(cloudinaryMock.deleteFile).toHaveBeenCalledWith(
      'goalshare/vision-boards/user-1/old',
    );
  });

  it('throws NotFoundException when vision mission statement does not exist', async () => {
    prismaMock.visionMission.findUnique.mockResolvedValue(null);

    await expect(service.getMyVisionMission('user-1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('lists paginated vision boards with searchTerm, targetYear, createdAt, and availableYears', async () => {
    prismaMock.visionBoard.findMany
      .mockResolvedValueOnce([{ id: 'vb-1', title: 'Dream House', targetYear: 2027 }])
      .mockResolvedValueOnce([{ targetYear: 2027 }, { targetYear: 2026 }]);
    prismaMock.visionBoard.count.mockResolvedValue(1);

    const result = await service.getMyVisionBoards('user-1', {
      page: 1,
      limit: 10,
      searchTerm: 'Dream',
      sortBy: 'createdAt',
      sortOrder: 'desc',
      createdAt: '2026-12',
      targetYear: 2027,
    });

    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
    expect(result.availableYears).toEqual([2027, 2026]);
    expect(prismaMock.visionBoard.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
    );
  });
});
