import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import {
  FileFieldsInterceptor,
  FileInterceptor,
} from '@nestjs/platform-express';
import {
  CurrentUser,
  Protected,
  type JwtPayload,
} from '../../common/index.js';
import {
  createMulterOptions,
  type UploadedFilePayload,
} from '../../shared/upload/index.js';
import {
  createVisionBoardSchema,
  listVisionBoardQuerySchema,
  updateVisionBoardSchema,
  upsertVisionMissionSchema,
  uuidParamSchema,
  type CreateVisionBoardInput,
  type ListVisionBoardQueryInput,
  type UpdateVisionBoardInput,
  type UpsertVisionMissionInput,
} from './dto/visson.schema.js';
import { VissonService } from './visson.service.js';

interface VisionUploadFields {
  image?: UploadedFilePayload[];
  images?: UploadedFilePayload[];
}

@Controller('visson')
export class VissonController {
  constructor(private readonly vissonService: VissonService) {}

  // ---------------------------------------------------------------------------
  // Vision & Mission Statement routes — declared before `:id` routes
  // ---------------------------------------------------------------------------

  @Protected()
  @Get('statement/me')
  getMyVisionMission(@CurrentUser() user: JwtPayload) {
    return this.vissonService.getMyVisionMission(user.sub);
  }

  @Protected()
  @Put('statement/me')
  upsertMyVisionMission(
    @CurrentUser() user: JwtPayload,
    @Body({ schema: upsertVisionMissionSchema })
    body: UpsertVisionMissionInput,
  ) {
    return this.vissonService.upsertMyVisionMission(user.sub, body);
  }

  @Protected()
  @Delete('statement/me')
  @HttpCode(HttpStatus.OK)
  deleteMyVisionMission(@CurrentUser() user: JwtPayload) {
    return this.vissonService.deleteMyVisionMission(user.sub);
  }

  // ---------------------------------------------------------------------------
  // Vision Board Photo CRUD (Cloudinary multipart uploads)
  // ---------------------------------------------------------------------------

  @Protected()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'image', maxCount: 1 },
        { name: 'images', maxCount: 15 },
      ],
      createMulterOptions(['image']),
    ),
  )
  createVisionBoard(
    @CurrentUser() user: JwtPayload,
    @Body({ schema: createVisionBoardSchema }) body: CreateVisionBoardInput,
    @UploadedFiles() files?: VisionUploadFields,
  ) {
    const allFiles: UploadedFilePayload[] = [
      ...(files?.image ?? []),
      ...(files?.images ?? []),
    ];

    return this.vissonService.createVisionBoard(user.sub, body, allFiles);
  }

  @Protected()
  @Get()
  getMyVisionBoards(
    @CurrentUser() user: JwtPayload,
    @Query({ schema: listVisionBoardQuerySchema })
    query: ListVisionBoardQueryInput,
  ) {
    return this.vissonService.getMyVisionBoards(user.sub, query);
  }

  @Protected()
  @Get(':id')
  getVisionBoardById(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.vissonService.getVisionBoardById(id, user.sub, user.role);
  }

  @Protected()
  @Patch(':id')
  @UseInterceptors(
    FileInterceptor('image', createMulterOptions(['image'])),
  )
  updateVisionBoard(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
    @Body({ schema: updateVisionBoardSchema }) body: UpdateVisionBoardInput,
    @UploadedFile() file?: UploadedFilePayload,
  ) {
    return this.vissonService.updateVisionBoard(
      id,
      user.sub,
      user.role,
      body,
      file,
    );
  }

  @Protected()
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  deleteVisionBoard(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.vissonService.deleteVisionBoard(id, user.sub, user.role);
  }
}
