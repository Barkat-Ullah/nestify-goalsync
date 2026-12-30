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
import { ClientService } from '../client/client.service.js';
import {
  createClientSchema,
  queryClientSchema,
  type CreateClientInput,
  type QueryClientInput,
} from '../client/dto/client.schema.js';
import {
  createGoalMilestoneSchema,
  createGoalSchema,
  goalSummaryQuerySchema,
  queryGoalSchema,
  updateGoalBreakTimeSchema,
  updateGoalMilestoneSchema,
  updateGoalSchema,
  updateGoalStatusSchema,
  uuidParamSchema,
  type CreateGoalInput,
  type CreateGoalMilestoneInput,
  type GoalSummaryQueryInput,
  type QueryGoalInput,
  type UpdateGoalBreakTimeInput,
  type UpdateGoalInput,
  type UpdateGoalMilestoneInput,
  type UpdateGoalStatusInput,
} from './dto/goal.schema.js';
import { GoalService } from './goal.service.js';

@Controller('goal')
export class GoalController {
  constructor(
    private readonly goalService: GoalService,
    private readonly clientService: ClientService,
  ) {}

  // ---------------------------------------------------------------------------
  // Static & Dashboard routes — declared before `:id` routes
  // ---------------------------------------------------------------------------

  /**
   * POST /api/v1/goal
   * Creates a new Goal for the authenticated user (`Create New Goal` modal).
   */
  @Protected()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  createGoal(
    @Body({ schema: createGoalSchema }) body: CreateGoalInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.createGoal(user.sub, body);
  }

  /**
   * GET /api/v1/goal/summary
   * Returns Mission dashboard progress metrics (goals count, client sessions,
   * client time spent, break time spent, and completion rate) for the current user.
   */
  @Protected()
  @Get('summary')
  getMissionSummary(
    @Query({ schema: goalSummaryQuerySchema }) query: GoalSummaryQueryInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.getMissionSummary(user.sub, query);
  }

  /**
   * GET /api/v1/goal/my
   * Always returns only the authenticated user's own goals with search,
   * frequency (`DAILY|WEEKLY|MONTHLY|YEARLY`), priority, status, and pagination.
   */
  @Protected()
  @Get('my')
  getMyGoals(
    @Query({ schema: queryGoalSchema }) query: QueryGoalInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.getMyGoals(query, user.sub, user.role, true);
  }

  /**
   * GET /api/v1/goal
   * Lists goals with search, frequency, priority, category, type, and status filters.
   * Standard users see only their own goals; ADMIN users see all goals.
   */
  @Protected()
  @Get()
  findAll(
    @Query({ schema: queryGoalSchema }) query: QueryGoalInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.getMyGoals(query, user.sub, user.role);
  }

  // ---------------------------------------------------------------------------
  // Goal-scoped Client routes (GoalDetails "Time spend with client" & "Add Client")
  // ---------------------------------------------------------------------------

  /**
   * POST /api/v1/goal/:goalId/clients
   * Adds a new Client attached directly to `:goalId` after verifying goal ownership.
   */
  @Protected()
  @Post(':goalId/clients')
  @HttpCode(HttpStatus.CREATED)
  addClientToGoal(
    @Param('goalId', { schema: uuidParamSchema }) goalId: string,
    @Body({ schema: createClientSchema }) body: CreateClientInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.addClient(user.sub, user.role, {
      ...body,
      goalId,
    });
  }

  /**
   * GET /api/v1/goal/:goalId/clients
   * Lists all clients associated with `:goalId` alongside client target,
   * completed count, remaining count, and total client time spent.
   */
  @Protected()
  @Get(':goalId/clients')
  getAllClientsByGoalId(
    @Param('goalId', { schema: uuidParamSchema }) goalId: string,
    @Query({ schema: queryClientSchema }) query: QueryClientInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.getAllClientsByGoalId(
      goalId,
      query,
      user.sub,
      user.role,
    );
  }

  // ---------------------------------------------------------------------------
  // Goal Milestones routes
  // ---------------------------------------------------------------------------

  /**
   * POST /api/v1/goal/:goalId/milestones
   * Creates a milestone inside an owned Goal.
   */
  @Protected()
  @Post(':goalId/milestones')
  @HttpCode(HttpStatus.CREATED)
  addMilestone(
    @Param('goalId', { schema: uuidParamSchema }) goalId: string,
    @Body({ schema: createGoalMilestoneSchema }) body: CreateGoalMilestoneInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.addMilestone(goalId, body, user.sub, user.role);
  }

  /**
   * GET /api/v1/goal/:goalId/milestones
   * Lists all milestones for an owned Goal ordered by `sortOrder`.
   */
  @Protected()
  @Get(':goalId/milestones')
  getMilestonesByGoalId(
    @Param('goalId', { schema: uuidParamSchema }) goalId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.getMilestonesByGoalId(goalId, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/goal/:goalId/milestones/:milestoneId/toggle
   * Toggles a milestone's completion state and updates goal progress if applicable.
   */
  @Protected()
  @Patch(':goalId/milestones/:milestoneId/toggle')
  toggleMilestone(
    @Param('goalId', { schema: uuidParamSchema }) goalId: string,
    @Param('milestoneId', { schema: uuidParamSchema }) milestoneId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.toggleMilestone(
      goalId,
      milestoneId,
      user.sub,
      user.role,
    );
  }

  /**
   * PATCH /api/v1/goal/:goalId/milestones/:milestoneId
   * Updates milestone title, due date, sort order, or completion flag.
   */
  @Protected()
  @Patch(':goalId/milestones/:milestoneId')
  updateMilestone(
    @Param('goalId', { schema: uuidParamSchema }) goalId: string,
    @Param('milestoneId', { schema: uuidParamSchema }) milestoneId: string,
    @Body({ schema: updateGoalMilestoneSchema }) body: UpdateGoalMilestoneInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.updateMilestone(
      goalId,
      milestoneId,
      body,
      user.sub,
      user.role,
    );
  }

  /**
   * DELETE /api/v1/goal/:goalId/milestones/:milestoneId
   * Deletes a milestone from an owned Goal.
   */
  @Protected()
  @Delete(':goalId/milestones/:milestoneId')
  @HttpCode(HttpStatus.OK)
  deleteMilestone(
    @Param('goalId', { schema: uuidParamSchema }) goalId: string,
    @Param('milestoneId', { schema: uuidParamSchema }) milestoneId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.deleteMilestone(
      goalId,
      milestoneId,
      user.sub,
      user.role,
    );
  }

  // ---------------------------------------------------------------------------
  // Single Goal `:id` routes
  // ---------------------------------------------------------------------------

  /**
   * GET /api/v1/goal/:id
   * Returns complete Goal Details including milestones, linked clients, and computed stats.
   */
  @Protected()
  @Get(':id')
  getGoalById(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.getGoalById(id, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/goal/:id
   * Partially updates Goal metadata (title, description, clientTarget, frequency, priority, due date).
   */
  @Protected()
  @Patch(':id')
  updateGoal(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateGoalSchema }) body: UpdateGoalInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.updateGoal(id, body, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/goal/:id/status
   * Transitions Goal status (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, `PAUSED`).
   */
  @Protected()
  @Patch(':id/status')
  updateGoalStatus(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateGoalStatusSchema }) body: UpdateGoalStatusInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.updateGoalStatus(id, body, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/goal/:id/break-time
   * Increments, sets, or resets `breakTimeSeconds` for the Goal Details break timer.
   */
  @Protected()
  @Patch(':id/break-time')
  goalBreakTimeSpent(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateGoalBreakTimeSchema }) body: UpdateGoalBreakTimeInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.goalBreakTimeSpent(id, body, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/goal/:id/start-day
   * Marks `dayStartedAt` on the goal ("Start Your Day" CTA) and moves `NOT_STARTED` to `IN_PROGRESS`.
   */
  @Protected()
  @Patch(':id/start-day')
  startDay(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.startDay(id, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/goal/:id/end-day
   * Marks `dayEndedAt` on the goal ("End Your Day" CTA).
   */
  @Protected()
  @Patch(':id/end-day')
  endDay(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.endDay(id, user.sub, user.role);
  }

  /**
   * DELETE /api/v1/goal/:id
   * Deletes an owned Goal (or any Goal for ADMIN).
   */
  @Protected()
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  deleteGoal(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.goalService.deleteGoal(id, user.sub, user.role);
  }
}
