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
import { DailyProgressService } from './daily-progress.service.js';
import {
  analyticsQuerySchema,
  heatmapQuerySchema,
  progressSummaryQuerySchema,
  queryDailyProgressSchema,
  queryGoalCheckInSchema,
  recentActivityQuerySchema,
  updateDailyProgressSchema,
  upsertDailyProgressSchema,
  upsertGoalCheckInSchema,
  uuidParamSchema,
  type AnalyticsQueryInput,
  type HeatmapQueryInput,
  type ProgressSummaryQueryInput,
  type QueryDailyProgressInput,
  type QueryGoalCheckInInput,
  type RecentActivityQueryInput,
  type UpdateDailyProgressInput,
  type UpsertDailyProgressInput,
  type UpsertGoalCheckInInput,
} from './dto/daily-progress.schema.js';

@Controller('daily-progress')
export class DailyProgressController {
  constructor(
    private readonly dailyProgressService: DailyProgressService,
  ) {}

  // ---------------------------------------------------------------------------
  // Static Analytics, Summary, Heatmap & Check-In routes (before `:id`)
  // ---------------------------------------------------------------------------

  /**
   * POST /api/v1/daily-progress
   * Logs or updates the authenticated user's DailyProgress snapshot for a date
   * and atomically updates their daily check-in streak.
   */
  @Protected()
  @Post()
  @HttpCode(HttpStatus.OK)
  upsertDailyProgress(
    @Body({ schema: upsertDailyProgressSchema }) body: UpsertDailyProgressInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.upsertDailyProgress(user.sub, body);
  }

  /**
   * GET /api/v1/daily-progress/analytics
   * Returns the complete Reports & Analytics dashboard payload (progress KPIs,
   * 7-day completion trend, frequency distribution, 4-week performance bars,
   * monthly deltas, streak info, and recent activity feed).
   */
  @Protected()
  @Get('analytics')
  getAnalytics(
    @Query({ schema: analyticsQuerySchema }) query: AnalyticsQueryInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.getAnalytics(user.sub, query);
  }

  /**
   * GET /api/v1/daily-progress/summary
   * Returns aggregated weekly or monthly DailyProgress summary metrics and streak info.
   */
  @Protected()
  @Get('summary')
  getProgressSummary(
    @Query({ schema: progressSummaryQuerySchema })
    query: ProgressSummaryQueryInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.getProgressSummary(user.sub, query);
  }

  /**
   * GET /api/v1/daily-progress/heatmap
   * Returns day-by-day activity counts and intensity levels (0..4) for a
   * habit consistency heatmap (`days` window or calendar `year`).
   */
  @Protected()
  @Get('heatmap')
  getConsistencyHeatmap(
    @Query({ schema: heatmapQuerySchema }) query: HeatmapQueryInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.getConsistencyHeatmap(user.sub, query);
  }

  /**
   * GET /api/v1/daily-progress/recent-activity
   * Returns a chronological timeline of recent check-ins, completed client
   * sessions, completed goals, and meetings (`today` | `week` | `month`).
   */
  @Protected()
  @Get('recent-activity')
  getRecentActivity(
    @Query({ schema: recentActivityQuerySchema })
    query: RecentActivityQueryInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.getRecentActivity(user.sub, query);
  }

  /**
   * POST /api/v1/daily-progress/check-ins
   * Logs or updates a daily GoalCheckIn for `(goalId, date)`, applies net
   * `progressDelta` to the Goal, updates DailyProgress, and advances user streak.
   */
  @Protected()
  @Post('check-ins')
  @HttpCode(HttpStatus.OK)
  upsertGoalCheckIn(
    @Body({ schema: upsertGoalCheckInSchema }) body: UpsertGoalCheckInInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.upsertGoalCheckIn(
      user.sub,
      user.role,
      body,
    );
  }

  /**
   * GET /api/v1/daily-progress/check-ins
   * Lists paginated GoalCheckIn entries with optional `goalId`, `date`, and range filters.
   */
  @Protected()
  @Get('check-ins')
  findGoalCheckIns(
    @Query({ schema: queryGoalCheckInSchema }) query: QueryGoalCheckInInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.findGoalCheckIns(
      query,
      user.sub,
      user.role,
    );
  }

  /**
   * DELETE /api/v1/daily-progress/check-ins/:checkInId
   * Deletes an owned GoalCheckIn and reverses its `progressDelta` on the parent Goal.
   */
  @Protected()
  @Delete('check-ins/:checkInId')
  @HttpCode(HttpStatus.OK)
  deleteGoalCheckIn(
    @Param('checkInId', { schema: uuidParamSchema }) checkInId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.deleteGoalCheckIn(
      checkInId,
      user.sub,
      user.role,
    );
  }

  /**
   * GET /api/v1/daily-progress/my
   * Always lists only the authenticated user's DailyProgress entries.
   */
  @Protected()
  @Get('my')
  findMine(
    @Query({ schema: queryDailyProgressSchema }) query: QueryDailyProgressInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.findAll(query, user.sub, user.role, true);
  }

  /**
   * GET /api/v1/daily-progress
   * Lists DailyProgress entries with date bounds and pagination (non-admins see
   * only their own records; ADMIN sees all).
   */
  @Protected()
  @Get()
  findAll(
    @Query({ schema: queryDailyProgressSchema }) query: QueryDailyProgressInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.findAll(query, user.sub, user.role);
  }

  // ---------------------------------------------------------------------------
  // Single DailyProgress `:id` routes
  // ---------------------------------------------------------------------------

  /**
   * GET /api/v1/daily-progress/:id
   * Retrieves a single DailyProgress record by UUID (owner or ADMIN only).
   */
  @Protected()
  @Get(':id')
  findOne(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.findOne(id, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/daily-progress/:id
   * Partially updates a DailyProgress record by UUID (owner or ADMIN only).
   */
  @Protected()
  @Patch(':id')
  update(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateDailyProgressSchema }) body: UpdateDailyProgressInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.update(id, body, user.sub, user.role);
  }

  /**
   * DELETE /api/v1/daily-progress/:id
   * Deletes a DailyProgress record by UUID (owner or ADMIN only).
   */
  @Protected()
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.dailyProgressService.remove(id, user.sub, user.role);
  }
}
