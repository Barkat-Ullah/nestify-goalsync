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
  createGlobalMyWhySchema,
  idParamSchema,
  queryGlobalMyWhySchema,
  updateGlobalMyWhySchema,
  type CreateGlobalMyWhyInput,
  type QueryGlobalMyWhyInput,
  type UpdateGlobalMyWhyInput,
} from './dto/global-my-why.schema.js';
import { GlobalMyWhyService } from './global-my-why.service.js';

@Controller('global-my-why')
export class GlobalMyWhyController {
  constructor(private readonly globalMyWhyService: GlobalMyWhyService) {}

  @Protected()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body({ schema: createGlobalMyWhySchema }) body: CreateGlobalMyWhyInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalMyWhyService.create(body, user.sub);
  }

  @Protected()
  @Get()
  findAll(
    @Query({ schema: queryGlobalMyWhySchema }) query: QueryGlobalMyWhyInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalMyWhyService.findAll(query, user.sub, user.role);
  }

  @Protected()
  @Get('my')
  findMine(
    @Query({ schema: queryGlobalMyWhySchema }) query: QueryGlobalMyWhyInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalMyWhyService.findAll(query, user.sub, user.role, true);
  }

  @Protected()
  @Get(':id')
  findOne(@Param('id', { schema: idParamSchema }) id: string, @CurrentUser() user: JwtPayload) {
    return this.globalMyWhyService.findOne(id, user.sub, user.role);
  }

  @Protected()
  @Patch(':id')
  update(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateGlobalMyWhySchema }) body: UpdateGlobalMyWhyInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.globalMyWhyService.update(id, body, user.sub, user.role);
  }

  @Protected()
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(@Param('id', { schema: idParamSchema }) id: string, @CurrentUser() user: JwtPayload) {
    return this.globalMyWhyService.remove(id, user.sub, user.role);
  }
}
