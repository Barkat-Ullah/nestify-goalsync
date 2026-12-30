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
  createMeetingSchema,
  queryMeetingSchema,
  updateMeetingSchema,
  updateMeetingStatusSchema,
  uuidParamSchema,
  type CreateMeetingInput,
  type QueryMeetingInput,
  type UpdateMeetingInput,
  type UpdateMeetingStatusInput,
} from './dto/meeting.schema.js';
import { MeetingService } from './meeting.service.js';

@Controller('meeting')
export class MeetingController {
  constructor(private readonly meetingService: MeetingService) {}

  /**
   * POST /api/v1/meeting
   * Logs a new client meeting for the authenticated user after validating client ownership.
   */
  @Protected()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body({ schema: createMeetingSchema }) body: CreateMeetingInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.create(user.sub, user.role, body);
  }

  /**
   * GET /api/v1/meeting
   * Lists meetings with searchTerm, clientId, type, status, scheduled date bounds, and pagination.
   */
  @Protected()
  @Get()
  findAll(
    @Query({ schema: queryMeetingSchema }) query: QueryMeetingInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.findAll(query, user.sub, user.role);
  }

  /**
   * GET /api/v1/meeting/my
   * Always returns only the authenticated user's own meetings.
   */
  @Protected()
  @Get('my')
  findMine(
    @Query({ schema: queryMeetingSchema }) query: QueryMeetingInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.findAll(query, user.sub, user.role, true);
  }

  /**
   * GET /api/v1/meeting/client/:clientId
   * Lists meetings for a single owned client in chronological order.
   */
  @Protected()
  @Get('client/:clientId')
  findByClientId(
    @Param('clientId', { schema: uuidParamSchema }) clientId: string,
    @Query({ schema: queryMeetingSchema }) query: QueryMeetingInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.findByClientId(
      clientId,
      query,
      user.sub,
      user.role,
    );
  }

  /**
   * GET /api/v1/meeting/:id
   * Returns a single meeting with its linked client summary (owner or ADMIN only).
   */
  @Protected()
  @Get(':id')
  findOne(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.findOne(id, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/meeting/:id
   * Updates meeting details (title, schedule, duration, type, agenda, outcome, actionItems, notes).
   */
  @Protected()
  @Patch(':id')
  update(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateMeetingSchema }) body: UpdateMeetingInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.update(id, body, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/meeting/:id/status
   * Updates meeting status (`SCHEDULED`, `COMPLETED`, `CANCELLED`, `RESCHEDULED`) and optional outcome notes.
   */
  @Protected()
  @Patch(':id/status')
  updateStatus(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateMeetingStatusSchema }) body: UpdateMeetingStatusInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.updateStatus(id, body, user.sub, user.role);
  }

  /**
   * DELETE /api/v1/meeting/:id
   * Deletes a meeting owned by the requester (or ADMIN).
   */
  @Protected()
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.meetingService.remove(id, user.sub, user.role);
  }
}
