import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import { Role, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CloudinaryService,
  type UploadedFilePayload,
} from '../../shared/upload/index.js';
import type {
  CreateVisionBoardInput,
  ListVisionBoardQueryInput,
  UpdateVisionBoardInput,
  UpsertVisionMissionInput,
} from './dto/visson.schema.js';
import { visionBoardSelect, visionMissionSelect } from './visson.select.js';

@Injectable()
export class VissonService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  // ---------------------------------------------------------------------------
  // Vision Board Photos (Cloudinary Upload + CRUD)
  // ---------------------------------------------------------------------------

  async createVisionBoard(
    userId: string,
    payload: CreateVisionBoardInput,
    files: UploadedFilePayload[],
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException(
        'Please upload at least one image file (field name: "image" or "images")',
      );
    }

    const parsedTargetDate = this.parseIsoDate(payload.targetDate);
    const targetYear =
      payload.targetYear ??
      (parsedTargetDate
        ? parsedTargetDate.getUTCFullYear()
        : new Date().getUTCFullYear());

    const uploadedAssets = await this.cloudinaryService.uploadMany(
      files,
      'image',
      `vision-boards/${userId}`,
    );

    try {
      const createdItems = await this.prisma.$transaction(
        uploadedAssets.map((asset, index) => {
          const sourceFile = files[index];
          const derivedTitle = this.resolveItemTitle(
            payload.title,
            sourceFile?.originalname,
            files.length,
            index,
          );

          return this.prisma.visionBoard.create({
            data: {
              userId,
              title: derivedTitle,
              description: payload.description ?? null,
              imageUrl: asset.url,
              imagePublicId: asset.publicId,
              targetYear,
              targetDate: parsedTargetDate,
            },
            select: visionBoardSelect,
          });
        }),
      );

      return {
        message:
          createdItems.length === 1
            ? 'Vision board created successfully'
            : `${createdItems.length} vision board items created successfully`,
        count: createdItems.length,
        item: createdItems[0],
        items: createdItems,
      };
    } catch (error) {
      // Roll back Cloudinary uploads if PostgreSQL persistence fails
      await Promise.all(
        uploadedAssets.map((asset) =>
          this.cloudinaryService.deleteFile(asset.publicId, asset.resourceType),
        ),
      );
      throw error;
    }
  }

  async getMyVisionBoards(userId: string, query: ListVisionBoardQueryInput) {
    const {
      page,
      limit,
      searchTerm,
      search,
      sortBy,
      sortOrder,
      createdAt,
      targetYear,
      year,
    } = query;

    const effectiveSearch = searchTerm ?? search;
    const effectiveYear = targetYear ?? year;

    const and: Prisma.VisionBoardWhereInput[] = [{ userId }];

    if (effectiveYear !== undefined) {
      and.push({ targetYear: effectiveYear });
    }

    if (effectiveSearch) {
      and.push({
        OR: [
          { title: { contains: effectiveSearch, mode: 'insensitive' as const } },
          {
            description: {
              contains: effectiveSearch,
              mode: 'insensitive' as const,
            },
          },
        ],
      });
    }

    if (createdAt) {
      const [parsedYear, month, day] = createdAt.split('-').map(Number);
      const gte = new Date(Date.UTC(parsedYear, month - 1, day ?? 1));
      const lt = day
        ? new Date(Date.UTC(parsedYear, month - 1, day + 1))
        : new Date(Date.UTC(parsedYear, month, 1));
      and.push({ createdAt: { gte, lt } });
    }

    const where: Prisma.VisionBoardWhereInput = { AND: and };

    const [data, total, yearRows] = await Promise.all([
      this.prisma.visionBoard.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: visionBoardSelect,
      }),
      this.prisma.visionBoard.count({ where }),
      this.prisma.visionBoard.findMany({
        where: { userId },
        select: { targetYear: true },
        distinct: ['targetYear'],
        orderBy: { targetYear: 'desc' },
      }),
    ]);

    const paginated = createPaginatedResult(data, page, limit, total);

    return {
      ...paginated,
      availableYears: yearRows.map((row) => row.targetYear),
    };
  }

  async getVisionBoardById(
    id: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    const item = await this.prisma.visionBoard.findUnique({
      where: { id },
      select: visionBoardSelect,
    });

    if (!item) {
      throw new NotFoundException('Vision board item not found');
    }

    this.assertOwnership(item.userId, requesterId, requesterRole);
    return item;
  }

  async updateVisionBoard(
    id: string,
    requesterId: string,
    requesterRole: Role,
    payload: UpdateVisionBoardInput,
    newImageFile?: UploadedFilePayload,
  ) {
    const existing = await this.prisma.visionBoard.findUnique({
      where: { id },
      select: visionBoardSelect,
    });

    if (!existing) {
      throw new NotFoundException('Vision board item not found');
    }

    this.assertOwnership(existing.userId, requesterId, requesterRole);

    const hasMetadataChanges =
      payload.title !== undefined ||
      payload.description !== undefined ||
      payload.targetYear !== undefined ||
      payload.targetDate !== undefined;

    if (!hasMetadataChanges && !newImageFile) {
      throw new BadRequestException(
        'Provide at least one field or a new image file to update',
      );
    }

    const uploadedAsset = newImageFile
      ? await this.cloudinaryService.uploadFile(
          newImageFile,
          'image',
          `vision-boards/${existing.userId}`,
        )
      : null;

    let nextTargetDate: Date | null | undefined;
    if (payload.targetDate === null) {
      nextTargetDate = null;
    } else if (payload.targetDate !== undefined) {
      nextTargetDate = this.parseIsoDate(payload.targetDate);
    }

    const nextTargetYear =
      payload.targetYear ??
      (nextTargetDate ? nextTargetDate.getUTCFullYear() : undefined);

    try {
      const updated = await this.prisma.visionBoard.update({
        where: { id },
        data: {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.description !== undefined
            ? { description: payload.description }
            : {}),
          ...(nextTargetYear !== undefined
            ? { targetYear: nextTargetYear }
            : {}),
          ...(nextTargetDate !== undefined
            ? { targetDate: nextTargetDate }
            : {}),
          ...(uploadedAsset
            ? {
                imageUrl: uploadedAsset.url,
                imagePublicId: uploadedAsset.publicId,
              }
            : {}),
        },
        select: visionBoardSelect,
      });

      // Clean up the replaced image on Cloudinary after DB commit succeeds
      if (uploadedAsset && existing.imagePublicId) {
        await this.cloudinaryService.deleteFile(existing.imagePublicId);
      }

      return updated;
    } catch (error) {
      if (uploadedAsset) {
        await this.cloudinaryService.deleteFile(
          uploadedAsset.publicId,
          uploadedAsset.resourceType,
        );
      }
      throw error;
    }
  }

  async deleteVisionBoard(
    id: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    const existing = await this.prisma.visionBoard.findUnique({
      where: { id },
      select: { id: true, userId: true, title: true, imagePublicId: true },
    });

    if (!existing) {
      throw new NotFoundException('Vision board item not found');
    }

    this.assertOwnership(existing.userId, requesterId, requesterRole);

    await this.prisma.visionBoard.delete({
      where: { id },
    });

    if (existing.imagePublicId) {
      await this.cloudinaryService.deleteFile(existing.imagePublicId);
    }

    return {
      message: 'Vision board item deleted successfully',
      deletedId: existing.id,
    };
  }

  // ---------------------------------------------------------------------------
  // Vision & Mission Statement (1-to-1 per user via VisionMission model)
  // ---------------------------------------------------------------------------

  async getMyVisionMission(userId: string) {
    const statement = await this.prisma.visionMission.findUnique({
      where: { userId },
      select: visionMissionSelect,
    });

    if (!statement) {
      throw new NotFoundException('Vision & mission statement not found');
    }

    return statement;
  }

  async upsertMyVisionMission(
    userId: string,
    payload: UpsertVisionMissionInput,
  ) {
    return this.prisma.visionMission.upsert({
      where: { userId },
      create: {
        userId,
        visionStatement: payload.visionStatement,
        missionStatement: payload.missionStatement,
        inspirationalQuote: payload.inspirationalQuote ?? null,
      },
      update: {
        visionStatement: payload.visionStatement,
        missionStatement: payload.missionStatement,
        ...(payload.inspirationalQuote !== undefined
          ? { inspirationalQuote: payload.inspirationalQuote }
          : {}),
      },
      select: visionMissionSelect,
    });
  }

  async deleteMyVisionMission(userId: string) {
    const existing = await this.prisma.visionMission.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Vision & mission statement not found');
    }

    await this.prisma.visionMission.delete({
      where: { userId },
    });

    return {
      message: 'Vision & mission statement deleted successfully',
      deletedId: existing.id,
    };
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private assertOwnership(
    ownerId: string,
    requesterId: string,
    requesterRole: Role,
  ): void {
    if (ownerId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to access this vision board item',
      );
    }
  }

  private parseIsoDate(dateStr?: string): Date | null {
    if (!dateStr) {
      return null;
    }

    const parsed = new Date(`${dateStr}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('Invalid targetDate value');
    }

    return parsed;
  }

  private resolveItemTitle(
    providedTitle: string | undefined,
    originalFilename: string | undefined,
    totalFiles: number,
    index: number,
  ): string {
    if (providedTitle) {
      return totalFiles > 1 ? `${providedTitle} (${index + 1})` : providedTitle;
    }

    if (originalFilename) {
      const cleaned = originalFilename
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      if (cleaned) {
        return cleaned.slice(0, 150);
      }
    }

    return totalFiles > 1 ? `Vision Photo ${index + 1}` : 'Vision Photo';
  }
}
