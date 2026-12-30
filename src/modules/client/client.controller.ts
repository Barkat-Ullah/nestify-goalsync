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
import { ClientService } from './client.service.js';
import {
  createClientSchema,
  queryClientSchema,
  updateClientSchema,
  updateClientStatusSchema,
  updateClientTimeSpentSchema,
  uuidParamSchema,
  type CreateClientInput,
  type QueryClientInput,
  type UpdateClientInput,
  type UpdateClientStatusInput,
  type UpdateClientTimeSpentInput,
} from './dto/client.schema.js';

@Controller('client')
export class ClientController {
  constructor(private readonly clientService: ClientService) {}

  /**
   * POST /api/v1/client
   * Creates a new client owned by the authenticated user (optionally linked to a goalId).
   */
  @Protected()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  addClient(
    @Body({ schema: createClientSchema }) body: CreateClientInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.addClient(user.sub, user.role, body);
  }

  /**
   * GET /api/v1/client
   * Lists clients with pagination, searchTerm, status, goalId, and date filters.
   * Standard users see only their own clients; ADMIN users see all clients.
   */
  @Protected()
  @Get()
  findAll(
    @Query({ schema: queryClientSchema }) query: QueryClientInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.findAll(query, user.sub, user.role);
  }

  /**
   * GET /api/v1/client/my
   * Always lists only the authenticated user's own clients regardless of role.
   */
  @Protected()
  @Get('my')
  findMine(
    @Query({ schema: queryClientSchema }) query: QueryClientInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.findAll(query, user.sub, user.role, true);
  }

  /**
   * GET /api/v1/client/goal/:goalId
   * Lists all clients associated with a specific goal along with completion and time summaries.
   */
  @Protected()
  @Get('goal/:goalId')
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

  /**
   * GET /api/v1/client/:id
   * Returns full details for a single client (owner or ADMIN only), including recent meetings.
   */
  @Protected()
  @Get(':id')
  getClientById(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.getClientById(id, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/client/:id
   * Partially updates client fields (fullName, phone, email, company, notes, tags, status, goalId).
   */
  @Protected()
  @Patch(':id')
  updateClient(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateClientSchema }) body: UpdateClientInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.updateClient(id, body, user.sub, user.role);
  }

  /**
   * PATCH /api/v1/client/:id/time-spent
   * Increments, sets, or resets `timeSpentSeconds` for the client session timer.
   */
  @Protected()
  @Patch(':id/time-spent')
  updateClientTimeSpent(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateClientTimeSpentSchema })
    body: UpdateClientTimeSpentInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.updateClientTimeSpent(
      id,
      body,
      user.sub,
      user.role,
    );
  }

  /**
   * PATCH /api/v1/client/:id/status
   * Updates only the client status (`PROSPECT`, `IN_PROGRESS`, `ACTIVE`, `COMPLETED`, `CONVERTED`, `INACTIVE`).
   */
  @Protected()
  @Patch(':id/status')
  updateClientStatus(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateClientStatusSchema }) body: UpdateClientStatusInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.updateClientStatus(
      id,
      body,
      user.sub,
      user.role,
    );
  }

  /**
   * DELETE /api/v1/client/:id
   * Permanently removes a client owned by the requester (or ADMIN).
   */
  @Protected()
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  removeClient(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientService.removeClient(id, user.sub, user.role);
  }
}
