import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import {
  CurrentUser,
  Protected,
  type JwtPayload,
} from '../../common/index.js';
import { Role } from '../../generated/prisma/client.js';
import {
  listUnapprovedUsersQuerySchema,
  listUsersQuerySchema,
  updateMyProfileSchema,
  updateProfileImgSchema,
  updateUserApprovalSchema,
  updateUserByAdminSchema,
  updateUserStatusSchema,
  uuidParamSchema,
  type ListUnapprovedUsersQueryInput,
  type ListUsersQueryInput,
  type UpdateMyProfileInput,
  type UpdateProfileImgInput,
  type UpdateUserApprovalInput,
  type UpdateUserByAdminInput,
  type UpdateUserStatusInput,
} from './dto/user.schema.js';
import { UserService } from './user.service.js';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  // ---------------------------------------------------------------------------
  // Authenticated User ("me") routes — declared before `:id` routes
  // ---------------------------------------------------------------------------

  @Protected()
  @Get('me')
  getMyProfileFromDB(@CurrentUser() user: JwtPayload) {
    return this.userService.getMyProfileFromDB(user.sub);
  }

  @Protected()
  @Patch('me')
  updateMyProfileIntoDB(
    @CurrentUser() user: JwtPayload,
    @Body({ schema: updateMyProfileSchema }) body: UpdateMyProfileInput,
  ) {
    return this.userService.updateMyProfileIntoDB(user.sub, body);
  }

  @Protected()
  @Patch('me/avatar')
  updateProfileImg(
    @CurrentUser() user: JwtPayload,
    @Body({ schema: updateProfileImgSchema }) body: UpdateProfileImgInput,
  ) {
    return this.userService.updateProfileImg(user.sub, body);
  }

  // ---------------------------------------------------------------------------
  // Admin listing & approval queue — declared before `:id` routes
  // ---------------------------------------------------------------------------

  @Protected(Role.ADMIN)
  @Get('unapproved')
  getAllUnApproveUser(
    @Query({ schema: listUnapprovedUsersQuerySchema })
    query: ListUnapprovedUsersQueryInput,
  ) {
    return this.userService.getAllUnApproveUser(query);
  }

  @Protected(Role.ADMIN)
  @Get()
  getAllUsersFromDB(
    @Query({ schema: listUsersQuerySchema }) query: ListUsersQueryInput,
  ) {
    return this.userService.getAllUsersFromDB(query);
  }

  // ---------------------------------------------------------------------------
  // Parameterized `:id` routes
  // ---------------------------------------------------------------------------

  @Protected()
  @Get(':id')
  getUserDetailsFromDB(
    @Param('id', { schema: uuidParamSchema }) id: string,
  ) {
    return this.userService.getUserDetailsFromDB(id);
  }

  @Protected(Role.ADMIN)
  @Patch(':id')
  updateUserIntoDb(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateUserByAdminSchema }) body: UpdateUserByAdminInput,
    @CurrentUser() admin: JwtPayload,
  ) {
    return this.userService.updateUserIntoDb(id, body, admin.sub);
  }

  @Protected(Role.ADMIN)
  @Patch(':id/status')
  updateUserStatus(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateUserStatusSchema }) body: UpdateUserStatusInput,
    @CurrentUser() admin: JwtPayload,
  ) {
    return this.userService.updateUserStatus(id, body, admin.sub);
  }

  @Protected(Role.ADMIN)
  @Patch(':id/approval')
  updateUserApproval(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateUserApprovalSchema }) body: UpdateUserApprovalInput,
    @CurrentUser() admin: JwtPayload,
  ) {
    return this.userService.updateUserApproval(id, body, admin.sub);
  }

  @Protected(Role.ADMIN)
  @Delete(':id/soft')
  @HttpCode(HttpStatus.OK)
  softDeleteUserIntoDB(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() admin: JwtPayload,
  ) {
    return this.userService.softDeleteUserIntoDB(id, admin.sub);
  }

  @Protected(Role.ADMIN)
  @Delete(':id/hard')
  @HttpCode(HttpStatus.OK)
  hardDeleteUserIntoDB(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() admin: JwtPayload,
  ) {
    return this.userService.hardDeleteUserIntoDB(id, admin.sub);
  }
}
