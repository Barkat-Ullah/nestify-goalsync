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
  Protected,
} from '../../common/index.js';
import { Role } from '../../generated/prisma/client.js';
import {
  createTestSchema,
  idParamSchema,
  queryTestSchema,
  updateTestSchema,
  type CreateTestInput,
  type QueryTestInput,
  type UpdateTestInput,
} from './dto/test.schema.js';
import { TestService } from './test.service.js';

// TODO: Review access rules for Test
@Controller('test')
export class TestController {
  constructor(private readonly testService: TestService) {}

  @Protected(Role.ADMIN)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body({ schema: createTestSchema }) body: CreateTestInput,
  ) {
    return this.testService.create(body);
  }

  @Protected()
  @Get()
  findAll(
    @Query({ schema: queryTestSchema }) query: QueryTestInput,
  ) {
    return this.testService.findAll(query);
  }

  @Protected()
  @Get(':id')
  findOne(@Param('id', { schema: idParamSchema }) id: string) {
    return this.testService.findOne(id);
  }

  @Protected(Role.ADMIN)
  @Patch(':id')
  update(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateTestSchema }) body: UpdateTestInput,
  ) {
    return this.testService.update(id, body);
  }

  @Protected(Role.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(@Param('id', { schema: idParamSchema }) id: string) {
    return this.testService.remove(id);
  }
}
