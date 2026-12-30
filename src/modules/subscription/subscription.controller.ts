import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  CurrentUser,
  Protected,
  Public,
  type JwtPayload,
} from '../../common/index.js';
import { Role } from '../../generated/prisma/client.js';
import {
  assignSubscriptionSchema,
  cancelMySubscriptionSchema,
  createSubscriptionPlanSchema,
  queryPaymentHistorySchema,
  querySubscriptionPlanSchema,
  updateSubscriptionPlanSchema,
  uuidParamSchema,
  type AssignSubscriptionInput,
  type CancelMySubscriptionInput,
  type CreateSubscriptionPlanInput,
  type QueryPaymentHistoryInput,
  type QuerySubscriptionPlanInput,
  type UpdateSubscriptionPlanInput,
} from './dto/subscription.schema.js';
import { SubscriptionService } from './subscription.service.js';

@Controller('subscription')
export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  // ---------------------------------------------------------------------------
  // Static routes — declared BEFORE parameterized `:id` routes
  // ---------------------------------------------------------------------------

  /**
   * GET /api/v1/subscription/config
   * Returns public Stripe configuration (`publishableKey`, `isStripeConfigured`,
   * `isWebhookConfigured`) for initializing Stripe Elements / React Native SDK on the client.
   */
  @Protected()
  @Get('config')
  getStripeConfig() {
    return this.subscriptionService.getStripePublicConfig();
  }

  /**
   * POST /api/v1/subscription/webhook
   * Public Stripe Webhook listener (`@Public()`) that verifies the `stripe-signature`
   * header against `STRIPE_WEBHOOK` using the raw request body and processes Stripe
   * subscription, invoice, and payment intent lifecycle events idempotently.
   */
  @Public()
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string | string[],
  ) {
    const rawPayload =
      req.rawBody ??
      (Buffer.isBuffer(req.body) || typeof req.body === 'string'
        ? req.body
        : undefined);
    return this.subscriptionService.handleWebhook(rawPayload, signature);
  }

  /**
   * POST /api/v1/subscription/assign
   * Authenticated user checkout/plan-switch endpoint (`assignSubscriptionToUser`):
   * accepts `{ planId, paymentMethodId }` where `paymentMethodId` is created client-side
   * using `STRIPE_PUBLISHED_KEY`, creates/updates the Stripe Subscription and Customer,
   * charges immediately (or returns 3DS `clientSecret`), and triggers Stripe webhooks.
   */
  @Protected()
  @Post('assign')
  @HttpCode(HttpStatus.OK)
  assignSubscriptionToUser(
    @Body({ schema: assignSubscriptionSchema }) body: AssignSubscriptionInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.subscriptionService.assignSubscriptionToUser(user.sub, body);
  }

  /**
   * GET /api/v1/subscription/me
   * Returns the authenticated user's current `UserSubscription` (including plan
   * details and recent payment transactions) along with free-trial & access status.
   */
  @Protected()
  @Get('me')
  getUserSubscription(@CurrentUser() user: JwtPayload) {
    return this.subscriptionService.getUserSubscription(user.sub);
  }

  /**
   * DELETE /api/v1/subscription/me
   * Cancels the authenticated user's subscription (`deleteMySubscription`).
   * Defaults to period-end cancellation (`cancel_at_period_end: true`); send
   * `{ "immediate": true }` to cancel immediately on Stripe and in PostgreSQL.
   */
  @Protected()
  @Delete('me')
  deleteMySubscription(
    @Body({ schema: cancelMySubscriptionSchema })
    body: CancelMySubscriptionInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.subscriptionService.deleteMySubscription(user.sub, body);
  }

  /**
   * GET /api/v1/subscription/me/payments
   * Returns the authenticated user's paginated Stripe `PaymentHistory` log.
   */
  @Protected()
  @Get('me/payments')
  getMyPaymentHistory(
    @Query({ schema: queryPaymentHistorySchema })
    query: QueryPaymentHistoryInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.subscriptionService.getMyPaymentHistory(user.sub, query);
  }

  /**
   * POST /api/v1/subscription
   * Admin only (`createIntoDb`): creates a `SubscriptionPlan` in PostgreSQL
   * AND creates the paired Product + recurring Price in Stripe.
   */
  @Protected(Role.ADMIN)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  createIntoDb(
    @Body({ schema: createSubscriptionPlanSchema })
    body: CreateSubscriptionPlanInput,
  ) {
    return this.subscriptionService.createIntoDb(body);
  }

  /**
   * GET /api/v1/subscription
   * Lists `SubscriptionPlan` catalog (`getAllSubscription`) with pagination, search,
   * filters (`tier`, `interval`, `isActive`), and sorting. Non-admins see active plans only.
   */
  @Protected()
  @Get()
  getAllSubscription(
    @Query({ schema: querySubscriptionPlanSchema })
    query: QuerySubscriptionPlanInput,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.subscriptionService.getAllSubscription(query, user.role);
  }

  // ---------------------------------------------------------------------------
  // Parameterized `:id` routes
  // ---------------------------------------------------------------------------

  /**
   * GET /api/v1/subscription/:id
   * Retrieves a single `SubscriptionPlan` by UUID (`getSubscriptionByIdFromDB`).
   * Soft-deleted (`isActive: false`) plans are hidden from non-admin users.
   */
  @Protected()
  @Get(':id')
  getSubscriptionByIdFromDB(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.subscriptionService.getSubscriptionByIdFromDB(id, user.role);
  }

  /**
   * PATCH /api/v1/subscription/:id
   * Admin only (`updateIntoDb`): updates a `SubscriptionPlan` in PostgreSQL and syncs
   * with Stripe (updates Product metadata in-place and rotates Stripe Price when price,
   * currency, or billing interval changes).
   */
  @Protected(Role.ADMIN)
  @Patch(':id')
  updateIntoDb(
    @Param('id', { schema: uuidParamSchema }) id: string,
    @Body({ schema: updateSubscriptionPlanSchema })
    body: UpdateSubscriptionPlanInput,
  ) {
    return this.subscriptionService.updateIntoDb(id, body);
  }

  /**
   * DELETE /api/v1/subscription/:id
   * Admin only (`deleteIntoDb`): soft-deletes a `SubscriptionPlan` (`isActive: false`
   * in PostgreSQL) and deactivates/archives the paired Stripe Price and Stripe Product.
   */
  @Protected(Role.ADMIN)
  @Delete(':id')
  deleteIntoDb(@Param('id', { schema: uuidParamSchema }) id: string) {
    return this.subscriptionService.deleteIntoDb(id);
  }
}
