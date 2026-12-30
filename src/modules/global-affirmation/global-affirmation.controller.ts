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
  Query,
} from '@nestjs/common';
import {
  CurrentUser,
  Protected,
  type JwtPayload,
} from '../../common/index.js';
import {
  createGlobalAffirmationSchema,
  idParamSchema,
  queryGlobalAffirmationSchema,
  updateGlobalAffirmationSchema,
  type CreateGlobalAffirmationInput,
  type QueryGlobalAffirmationInput,
  type UpdateGlobalAffirmationInput,
} from './dto/global-affirmation.schema.js';
import { GlobalAffirmationService } from './global-affirmation.service.js';

@Controller('global-affirmation')
export class GlobalAffirmationController {
  constructor(private readonly globalAffirmationService: GlobalAffirmationService) {}

  @Protected()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body({ schema: createGlobalAffirmationSchema }) body: CreateGlobalAffirmationInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalAffirmationService.create(body, user.sub);
  }

  @Protected()
  @Get()
  findAll(
    @Query({ schema: queryGlobalAffirmationSchema }) query: QueryGlobalAffirmationInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalAffirmationService.findAll(query, user.sub, user.role);
  }

  @Protected()
  @Get('my')
  findMine(
    @Query({ schema: queryGlobalAffirmationSchema }) query: QueryGlobalAffirmationInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalAffirmationService.findAll(query, user.sub, user.role, true);
  }

  @Protected()
  @Get(':id')
  findOne(@Param('id', { schema: idParamSchema }) id: string, @CurrentUser() user: JwtPayload) {
    return this.globalAffirmationService.findOne(id, user.sub, user.role);
  }

  @Protected()
  @Patch(':id')
  update(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateGlobalAffirmationSchema }) body: UpdateGlobalAffirmationInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalAffirmationService.update(id, body, user.sub, user.role);
  }

  @Protected()
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(@Param('id', { schema: idParamSchema }) id: string, @CurrentUser() user: JwtPayload) {
    return this.globalAffirmationService.remove(id, user.sub, user.role);
  }
}
