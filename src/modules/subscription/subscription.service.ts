import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { createPaginatedResult } from '../../common/index.js';
import type { EnvConfig } from '../../config/env.schema.js';
import {
  PaymentStatus,
  Role,
  SubscriptionStatus,
  UserStatus,
  type Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  AssignSubscriptionInput,
  CancelMySubscriptionInput,
  CreateSubscriptionPlanInput,
  QueryPaymentHistoryInput,
  QuerySubscriptionPlanInput,
  UpdateSubscriptionPlanInput,
} from './dto/subscription.schema.js';
import {
  paymentHistorySelect,
  subscriptionPlanSelect,
  userSubscriptionSelect,
} from './subscription.select.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);
  private stripeClient: Stripe | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {
    const secretKey = this.configService.get('STRIPE_SECRET_KEY', {
      infer: true,
    });
    if (secretKey) {
      this.stripeClient = new Stripe(secretKey);
    } else {
      this.logger.warn(
        'STRIPE_SECRET_KEY is not configured; Stripe billing endpoints will return a configuration error until set.',
      );
    }
  }

  /**
   * Returns public Stripe configuration metadata needed by the frontend SDK
   * (without exposing secret or webhook signing keys).
   */
  getStripePublicConfig() {
    const publishableKey =
      this.configService.get('STRIPE_PUBLISHED_KEY', { infer: true }) ?? null;
    const secretKey = this.configService.get('STRIPE_SECRET_KEY', {
      infer: true,
    });
    const webhookSecret = this.configService.get('STRIPE_WEBHOOK', {
      infer: true,
    });

    return {
      publishableKey,
      isStripeConfigured: Boolean(publishableKey && secretKey),
      isWebhookConfigured: Boolean(webhookSecret),
    };
  }

  /**
   * Admin: Creates a new `SubscriptionPlan` in PostgreSQL and simultaneously creates
   * the paired Stripe Product and recurring Stripe Price.
   */
  async createIntoDb(dto: CreateSubscriptionPlanInput) {
    const stripe = this.requireStripe();

    const existing = await this.prisma.subscriptionPlan.findUnique({
      where: { tier: dto.tier },
      select: { id: true, isActive: true },
    });

    if (existing) {
      throw new ConflictException(
        `A subscription plan for tier ${dto.tier} already exists${existing.isActive ? '' : ' (currently soft-deleted/inactive)'}. Update it instead.`,
      );
    }

    const currency = (dto.currency ?? 'USD').toUpperCase();
    const interval = dto.interval ?? 'month';
    const features = dto.features ?? [];
    const isActive = dto.isActive ?? true;

    let createdProductId: string | null = null;
    let createdPriceId: string | null = null;

    try {
      const product = await stripe.products.create({
        name: dto.name,
        ...(dto.description ? { description: dto.description } : {}),
        active: isActive,
        metadata: {
          tier: dto.tier,
          ...(dto.maxClients != null
            ? { maxClients: String(dto.maxClients) }
            : {}),
        },
      });
      createdProductId = product.id;

      const price = await stripe.prices.create({
        product: product.id,
        unit_amount: dto.priceCents,
        currency: currency.toLowerCase(),
        recurring: { interval },
        active: isActive,
        nickname: `${dto.name} (${dto.tier} / ${interval})`,
        metadata: { tier: dto.tier },
      });
      createdPriceId = price.id;

      await stripe.products.update(product.id, { default_price: price.id });

      const plan = await this.prisma.subscriptionPlan.create({
        data: {
          name: dto.name,
          tier: dto.tier,
          description: dto.description ?? null,
          priceCents: dto.priceCents,
          currency,
          interval,
          stripePriceId: price.id,
          features,
          maxClients: dto.maxClients ?? null,
          isActive,
        },
        select: subscriptionPlanSelect,
      });

      return plan;
    } catch (error) {
      if (createdPriceId) {
        await stripe.prices
          .update(createdPriceId, { active: false })
          .catch(() => undefined);
      }
      if (createdProductId) {
        await stripe.products
          .update(createdProductId, { active: false })
          .catch(() => undefined);
      }
      this.rethrowMappedError(error, 'Failed to create subscription plan');
    }
  }

  /**
   * Lists `SubscriptionPlan` records with pagination, search, filters, and sorting.
   * Non-admin users are always restricted to `isActive: true` plans; Admins can inspect
   * soft-deleted/inactive plans as well.
   */
  async getAllSubscription(query: QuerySubscriptionPlanInput, role: Role) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const skip = (page - 1) * limit;

    const where: Prisma.SubscriptionPlanWhereInput = {};

    if (role !== Role.ADMIN) {
      where.isActive = true;
    } else if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    } else if (query.includeInactive === false) {
      where.isActive = true;
    }

    if (query.tier) {
      where.tier = query.tier;
    }

    if (query.interval) {
      where.interval = query.interval;
    }

    if (query.searchTerm) {
      where.OR = [
        { name: { contains: query.searchTerm, mode: 'insensitive' } },
        { description: { contains: query.searchTerm, mode: 'insensitive' } },
      ];
    }

    const sortBy = query.sortBy ?? 'priceCents';
    const sortOrder = query.sortOrder ?? 'asc';
    const orderBy: Prisma.SubscriptionPlanOrderByWithRelationInput = {
      [sortBy]: sortOrder,
    };

    const [data, total] = await Promise.all([
      this.prisma.subscriptionPlan.findMany({
        where,
        select: subscriptionPlanSelect,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.subscriptionPlan.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  /**
   * Retrieves a single `SubscriptionPlan` by ID.
   * Non-admin callers cannot view soft-deleted (`isActive: false`) plans.
   */
  async getSubscriptionByIdFromDB(id: string, role: Role) {
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      select: subscriptionPlanSelect,
    });

    if (!plan || (!plan.isActive && role !== Role.ADMIN)) {
      throw new NotFoundException('Subscription plan not found');
    }

    return plan;
  }

  /**
   * Admin: Updates a `SubscriptionPlan` in PostgreSQL and synchronizes changes to Stripe.
   * Updates Product metadata/details in-place; if pricing (`priceCents`, `currency`, or `interval`)
   * changed, creates a new immutable Stripe Price, updates Product default price, deactivates
   * the old Stripe Price, and stores the new `stripePriceId`.
   */
  async updateIntoDb(id: string, dto: UpdateSubscriptionPlanInput) {
    const stripe = this.requireStripe();

    const existing = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      select: subscriptionPlanSelect,
    });

    if (!existing) {
      throw new NotFoundException('Subscription plan not found');
    }

    if (dto.tier && dto.tier !== existing.tier) {
      const conflict = await this.prisma.subscriptionPlan.findFirst({
        where: { tier: dto.tier, id: { not: id } },
        select: { id: true },
      });
      if (conflict) {
        throw new ConflictException(
          `Another subscription plan already uses tier ${dto.tier}.`,
        );
      }
    }

    const nextName = dto.name ?? existing.name;
    const nextTier = dto.tier ?? existing.tier;
    const nextDescription =
      dto.description !== undefined ? dto.description : existing.description;
    const nextPriceCents = dto.priceCents ?? existing.priceCents;
    const nextCurrency = (dto.currency ?? existing.currency).toUpperCase();
    const nextInterval = (dto.interval ?? existing.interval) as
      | 'month'
      | 'year'
      | 'week'
      | 'day';
    const nextMaxClients =
      dto.maxClients !== undefined ? dto.maxClients : existing.maxClients;
    const nextIsActive = dto.isActive ?? existing.isActive;

    const priceChanged =
      nextPriceCents !== existing.priceCents ||
      nextCurrency !== existing.currency.toUpperCase() ||
      nextInterval !== existing.interval;

    let nextStripePriceId = existing.stripePriceId;

    try {
      let productId: string | null = null;
      const oldPriceId = existing.stripePriceId;

      if (oldPriceId) {
        try {
          const retrievedPrice = await stripe.prices.retrieve(oldPriceId);
          productId =
            typeof retrievedPrice.product === 'string'
              ? retrievedPrice.product
              : retrievedPrice.product.id;
        } catch (error) {
          if (!this.isStripeResourceMissingError(error)) {
            throw error;
          }
          productId = null;
        }
      }

      if (!productId) {
        const product = await stripe.products.create({
          name: nextName,
          ...(nextDescription ? { description: nextDescription } : {}),
          active: nextIsActive,
          metadata: {
            tier: nextTier,
            ...(nextMaxClients != null
              ? { maxClients: String(nextMaxClients) }
              : {}),
          },
        });
        productId = product.id;

        const price = await stripe.prices.create({
          product: productId,
          unit_amount: nextPriceCents,
          currency: nextCurrency.toLowerCase(),
          recurring: { interval: nextInterval },
          active: nextIsActive,
          nickname: `${nextName} (${nextTier} / ${nextInterval})`,
          metadata: { tier: nextTier },
        });
        await stripe.products.update(productId, { default_price: price.id });
        nextStripePriceId = price.id;
      } else {
        await stripe.products.update(productId, {
          name: nextName,
          description: nextDescription ?? '',
          active: nextIsActive,
          metadata: {
            tier: nextTier,
            maxClients: nextMaxClients != null ? String(nextMaxClients) : '',
          },
        });

        if (priceChanged) {
          const newPrice = await stripe.prices.create({
            product: productId,
            unit_amount: nextPriceCents,
            currency: nextCurrency.toLowerCase(),
            recurring: { interval: nextInterval },
            active: nextIsActive,
            nickname: `${nextName} (${nextTier} / ${nextInterval})`,
            metadata: { tier: nextTier },
          });
          await stripe.products.update(productId, {
            default_price: newPrice.id,
          });
          if (oldPriceId) {
            await stripe.prices
              .update(oldPriceId, { active: false })
              .catch(() => undefined);
          }
          nextStripePriceId = newPrice.id;
        } else if (
          dto.isActive !== undefined &&
          dto.isActive !== existing.isActive &&
          oldPriceId
        ) {
          await stripe.prices.update(oldPriceId, { active: nextIsActive });
        }
      }

      return await this.prisma.subscriptionPlan.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: nextName }),
          ...(dto.tier !== undefined && { tier: nextTier }),
          ...(dto.description !== undefined && {
            description: nextDescription,
          }),
          ...(dto.priceCents !== undefined && { priceCents: nextPriceCents }),
          ...(dto.currency !== undefined && { currency: nextCurrency }),
          ...(dto.interval !== undefined && { interval: nextInterval }),
          ...(dto.features !== undefined && { features: dto.features }),
          ...(dto.maxClients !== undefined && { maxClients: nextMaxClients }),
          ...(dto.isActive !== undefined && { isActive: nextIsActive }),
          stripePriceId: nextStripePriceId,
        },
        select: subscriptionPlanSelect,
      });
    } catch (error) {
      this.rethrowMappedError(error, 'Failed to update subscription plan');
    }
  }

  /**
   * Admin: Soft-deletes a `SubscriptionPlan` (`isActive: false` in PostgreSQL)
   * and deactivates/archives both its Stripe Price and Stripe Product (`active: false`)
   * so no new subscriptions can be created against it while preserving billing history.
   */
  async deleteIntoDb(id: string) {
    const stripe = this.requireStripe();

    const existing = await this.prisma.subscriptionPlan.findUnique({
      where: { id },
      select: subscriptionPlanSelect,
    });

    if (!existing) {
      throw new NotFoundException('Subscription plan not found');
    }

    try {
      if (existing.stripePriceId) {
        let productId: string | null = null;
        try {
          const price = await stripe.prices.retrieve(existing.stripePriceId);
          productId =
            typeof price.product === 'string'
              ? price.product
              : price.product.id;

          if (price.active) {
            await stripe.prices.update(existing.stripePriceId, {
              active: false,
            });
          }
        } catch (error) {
          if (!this.isStripeResourceMissingError(error)) {
            throw error;
          }
        }

        if (productId) {
          try {
            await stripe.products.update(productId, { active: false });
          } catch (error) {
            if (!this.isStripeResourceMissingError(error)) {
              throw error;
            }
          }
        }
      }

      return await this.prisma.subscriptionPlan.update({
        where: { id },
        data: { isActive: false },
        select: subscriptionPlanSelect,
      });
    } catch (error) {
      this.rethrowMappedError(error, 'Failed to deactivate subscription plan');
    }
  }

  /**
   * User: Subscribes to or switches to a `SubscriptionPlan` using a frontend-generated
   * Stripe `paymentMethodId` (`pm_...` created via `STRIPE_PUBLISHED_KEY`).
   * Ensures a Stripe Customer exists, attaches & sets the PaymentMethod as default,
   * creates or updates the Stripe Subscription (triggering Stripe webhooks), validates
   * instant charge / 3DS requirement, and persists `UserSubscription` + `PaymentHistory`.
   */
  async assignSubscriptionToUser(userId: string, dto: AssignSubscriptionInput) {
    const stripe = this.requireStripe();

    const [user, plan, existingSub] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          deletedAt: true,
        },
      }),
      this.prisma.subscriptionPlan.findUnique({
        where: { id: dto.planId },
        select: subscriptionPlanSelect,
      }),
      this.prisma.userSubscription.findUnique({
        where: { userId },
        select: userSubscriptionSelect,
      }),
    ]);

    if (!user || user.deletedAt) {
      throw new NotFoundException('User account not found');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(
        `Your account is ${user.status.toLowerCase()} and cannot purchase a subscription.`,
      );
    }

    if (!plan || !plan.isActive) {
      throw new NotFoundException('Subscription plan not found or inactive');
    }

    if (!plan.stripePriceId) {
      throw new BadRequestException(
        'Selected plan is missing a synced Stripe Price ID',
      );
    }

    if (
      existingSub &&
      existingSub.planId === plan.id &&
      existingSub.status === SubscriptionStatus.ACTIVE &&
      !existingSub.cancelAtPeriodEnd
    ) {
      throw new ConflictException(
        'You already have an active subscription for this plan.',
      );
    }

    try {
      let stripeCustomerId = existingSub?.stripeCustomerId ?? null;

      if (stripeCustomerId) {
        try {
          const customer = await stripe.customers.retrieve(stripeCustomerId);
          if ('deleted' in customer && customer.deleted) {
            stripeCustomerId = null;
          }
        } catch (error) {
          if (this.isStripeResourceMissingError(error)) {
            stripeCustomerId = null;
          } else {
            throw error;
          }
        }
      }

      if (!stripeCustomerId) {
        const customer = await stripe.customers.create({
          email: user.email,
          name: user.fullName,
          metadata: { userId },
        });
        stripeCustomerId = customer.id;

        // Persist Stripe Customer ID before triggering subscription webhooks
        await this.prisma.userSubscription.upsert({
          where: { userId },
          update: { stripeCustomerId },
          create: {
            userId,
            stripeCustomerId,
            status: SubscriptionStatus.TRIALING,
          },
        });
      }

      const paymentMethod = await stripe.paymentMethods.retrieve(
        dto.paymentMethodId,
      );
      const attachedCustomer =
        typeof paymentMethod.customer === 'string'
          ? paymentMethod.customer
          : (paymentMethod.customer?.id ?? null);

      if (attachedCustomer && attachedCustomer !== stripeCustomerId) {
        throw new BadRequestException(
          'Provided paymentMethodId is already attached to a different Stripe customer.',
        );
      }

      if (!attachedCustomer) {
        await stripe.paymentMethods.attach(dto.paymentMethodId, {
          customer: stripeCustomerId,
        });
      }

      await stripe.customers.update(stripeCustomerId, {
        invoice_settings: {
          default_payment_method: dto.paymentMethodId,
        },
      });

      let currentStripeSub: Stripe.Subscription | null = null;
      if (existingSub?.stripeSubscriptionId) {
        try {
          const retrieved = await stripe.subscriptions.retrieve(
            existingSub.stripeSubscriptionId,
          );
          if (
            retrieved.status !== 'canceled' &&
            retrieved.status !== 'incomplete_expired'
          ) {
            currentStripeSub = retrieved;
          }
        } catch (error) {
          if (!this.isStripeResourceMissingError(error)) {
            throw error;
          }
        }
      }

      let stripeSubscription: Stripe.Subscription;
      if (currentStripeSub) {
        const existingItemId = currentStripeSub.items.data[0]?.id;
        stripeSubscription = await stripe.subscriptions.update(
          currentStripeSub.id,
          {
            items: existingItemId
              ? [{ id: existingItemId, price: plan.stripePriceId }]
              : [{ price: plan.stripePriceId }],
            default_payment_method: dto.paymentMethodId,
            cancel_at_period_end: false,
            proration_behavior: 'always_invoice',
            payment_behavior: 'allow_incomplete',
            payment_settings: {
              save_default_payment_method: 'on_subscription',
            },
            expand: [
              'latest_invoice.confirmation_secret',
              'latest_invoice.payments',
            ],
            metadata: {
              userId,
              planId: plan.id,
              tier: plan.tier,
            },
          },
        );
      } else {
        stripeSubscription = await stripe.subscriptions.create({
          customer: stripeCustomerId,
          items: [{ price: plan.stripePriceId }],
          default_payment_method: dto.paymentMethodId,
          payment_behavior: 'allow_incomplete',
          payment_settings: {
            save_default_payment_method: 'on_subscription',
          },
          expand: [
            'latest_invoice.confirmation_secret',
            'latest_invoice.payments',
          ],
          metadata: {
            userId,
            planId: plan.id,
            tier: plan.tier,
          },
        });
      }

      const latestInvoice =
        stripeSubscription.latest_invoice &&
        typeof stripeSubscription.latest_invoice === 'object'
          ? stripeSubscription.latest_invoice
          : null;
      const invoiceId =
        typeof stripeSubscription.latest_invoice === 'string'
          ? stripeSubscription.latest_invoice
          : (latestInvoice?.id ?? null);
      const clientSecret =
        latestInvoice?.confirmation_secret?.client_secret ?? null;
      const paymentIntentId = this.extractInvoicePaymentIntentId(latestInvoice);

      let requiresAction = false;
      if (stripeSubscription.status === 'incomplete' && paymentIntentId) {
        const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
        if (pi.status === 'requires_payment_method' && pi.last_payment_error) {
          await this.recordPaymentHistory({
            userId,
            subscriptionId: existingSub?.id ?? null,
            amountCents: latestInvoice?.amount_due ?? plan.priceCents,
            currency: (
              latestInvoice?.currency ?? plan.currency
            ).toUpperCase(),
            status: PaymentStatus.FAILED,
            stripePaymentIntentId: paymentIntentId,
            stripeInvoiceId: invoiceId,
            paidAt: null,
          });
          throw new BadRequestException(
            pi.last_payment_error.message ??
              'Payment failed. Please try another card.',
          );
        }
        requiresAction = pi.status === 'requires_action';
      } else if (stripeSubscription.status === 'incomplete' && clientSecret) {
        requiresAction = true;
      }

      const { currentPeriodStart, currentPeriodEnd } =
        this.extractSubscriptionPeriod(stripeSubscription);
      const mappedStatus = this.mapStripeSubscriptionStatus(
        stripeSubscription.status,
      );

      const savedSubscription = await this.prisma.userSubscription.upsert({
        where: { userId },
        update: {
          planId: plan.id,
          status: mappedStatus,
          stripeCustomerId,
          stripeSubscriptionId: stripeSubscription.id,
          currentPeriodStart,
          currentPeriodEnd,
          cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end ?? false,
        },
        create: {
          userId,
          planId: plan.id,
          status: mappedStatus,
          stripeCustomerId,
          stripeSubscriptionId: stripeSubscription.id,
          currentPeriodStart,
          currentPeriodEnd,
          cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end ?? false,
        },
        select: userSubscriptionSelect,
      });

      let savedPayment = null;
      if (invoiceId || paymentIntentId) {
        const paidNow =
          stripeSubscription.status === 'active' ||
          latestInvoice?.status === 'paid';
        const paidAtSeconds = latestInvoice?.status_transitions?.paid_at;
        savedPayment = await this.recordPaymentHistory({
          userId,
          subscriptionId: savedSubscription.id,
          amountCents: paidNow
            ? (latestInvoice?.amount_paid ?? plan.priceCents)
            : (latestInvoice?.amount_due ?? plan.priceCents),
          currency: (latestInvoice?.currency ?? plan.currency).toUpperCase(),
          status: paidNow ? PaymentStatus.SUCCEEDED : PaymentStatus.PENDING,
          stripePaymentIntentId: paymentIntentId,
          stripeInvoiceId: invoiceId,
          paidAt: paidNow
            ? paidAtSeconds
              ? new Date(paidAtSeconds * 1000)
              : new Date()
            : null,
        });
      }

      const stripeStatus: string = stripeSubscription.status;

      return {
        subscription: savedSubscription,
        payment: savedPayment,
        stripe: {
          customerId: stripeCustomerId,
          subscriptionId: stripeSubscription.id,
          status: stripeStatus,
          invoiceId,
          paymentIntentId,
          requiresAction,
          clientSecret: requiresAction ? clientSecret : null,
        },
      };
    } catch (error) {
      this.rethrowMappedError(error, 'Failed to assign subscription');
    }
  }

  /**
   * User: Returns the authenticated user's current `UserSubscription` (including plan
   * details and recent payment transactions) alongside trial/access status from `User`.
   */
  async getUserSubscription(userId: string) {
    const [user, userSubscription] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          deletedAt: true,
          isApproved: true,
          trialStartsAt: true,
          trialEndsAt: true,
        },
      }),
      this.prisma.userSubscription.findUnique({
        where: { userId },
        select: {
          ...userSubscriptionSelect,
          payments: {
            select: paymentHistorySelect,
            orderBy: { createdAt: 'desc' },
            take: 10,
          },
        },
      }),
    ]);

    if (!user || user.deletedAt) {
      throw new NotFoundException('User account not found');
    }

    const now = new Date();
    const isTrialActive = Boolean(user.trialEndsAt && user.trialEndsAt > now);
    const trialDaysRemaining =
      user.trialEndsAt && user.trialEndsAt > now
        ? Math.ceil((user.trialEndsAt.getTime() - now.getTime()) / MS_PER_DAY)
        : 0;

    const hasActiveSubscription = Boolean(
      userSubscription &&
      userSubscription.planId &&
      (userSubscription.status === SubscriptionStatus.ACTIVE ||
        (userSubscription.status === SubscriptionStatus.TRIALING &&
          (!userSubscription.currentPeriodEnd ||
            userSubscription.currentPeriodEnd > now))),
    );

    const effectiveTier = hasActiveSubscription
      ? (userSubscription?.plan?.tier ?? null)
      : null;

    const accessSource = hasActiveSubscription
      ? 'SUBSCRIPTION'
      : isTrialActive
        ? 'FREE_TRIAL'
        : 'NONE';

    return {
      subscription: userSubscription,
      trial: {
        trialStartsAt: user.trialStartsAt,
        trialEndsAt: user.trialEndsAt,
        isTrialActive,
        trialDaysRemaining,
      },
      access: {
        hasActiveSubscription,
        isTrialActive,
        hasAccess: hasActiveSubscription || isTrialActive,
        effectiveTier,
        accessSource,
      },
    };
  }

  /**
   * User: Cancels the authenticated user's own subscription on Stripe and updates PostgreSQL.
   * Defaults to period-end cancellation (`cancel_at_period_end: true`); pass `{ immediate: true }`
   * to terminate immediately on Stripe and mark `status: CANCELLED`.
   */
  async deleteMySubscription(userId: string, dto: CancelMySubscriptionInput) {
    const stripe = this.requireStripe();

    const existingSub = await this.prisma.userSubscription.findUnique({
      where: { userId },
      select: userSubscriptionSelect,
    });

    if (!existingSub) {
      throw new NotFoundException('No subscription found for your account');
    }

    const immediate = dto.immediate ?? false;

    if (!existingSub.stripeSubscriptionId) {
      if (existingSub.status === SubscriptionStatus.CANCELLED) {
        throw new BadRequestException('Your subscription is already cancelled.');
      }

      return this.prisma.userSubscription.update({
        where: { userId },
        data: {
          status: SubscriptionStatus.CANCELLED,
          cancelAtPeriodEnd: false,
        },
        select: userSubscriptionSelect,
      });
    }

    if (existingSub.status === SubscriptionStatus.CANCELLED && !immediate) {
      throw new BadRequestException('Your subscription is already cancelled.');
    }

    if (!immediate && existingSub.cancelAtPeriodEnd) {
      throw new BadRequestException(
        'Your subscription is already scheduled to cancel at the end of the current billing period.',
      );
    }

    try {
      if (immediate) {
        try {
          await stripe.subscriptions.cancel(existingSub.stripeSubscriptionId);
        } catch (error) {
          if (!this.isStripeResourceMissingError(error)) {
            throw error;
          }
        }

        return await this.prisma.userSubscription.update({
          where: { userId },
          data: {
            status: SubscriptionStatus.CANCELLED,
            cancelAtPeriodEnd: false,
            currentPeriodEnd: new Date(),
          },
          select: userSubscriptionSelect,
        });
      }

      const updatedStripeSub = await stripe.subscriptions.update(
        existingSub.stripeSubscriptionId,
        { cancel_at_period_end: true },
      );

      const { currentPeriodStart, currentPeriodEnd } =
        this.extractSubscriptionPeriod(updatedStripeSub);

      return await this.prisma.userSubscription.update({
        where: { userId },
        data: {
          status: this.mapStripeSubscriptionStatus(updatedStripeSub.status),
          cancelAtPeriodEnd: true,
          currentPeriodStart,
          currentPeriodEnd,
        },
        select: userSubscriptionSelect,
      });
    } catch (error) {
      this.rethrowMappedError(error, 'Failed to cancel subscription');
    }
  }

  /**
   * User: Returns paginated `PaymentHistory` transactions for the authenticated user.
   */
  async getMyPaymentHistory(userId: string, query: QueryPaymentHistoryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const skip = (page - 1) * limit;

    const where: Prisma.PaymentHistoryWhereInput = { userId };
    if (query.status) {
      where.status = query.status;
    }

    const sortOrder = query.sortOrder ?? 'desc';

    const [data, total] = await Promise.all([
      this.prisma.paymentHistory.findMany({
        where,
        select: paymentHistorySelect,
        orderBy: { createdAt: sortOrder },
        skip,
        take: limit,
      }),
      this.prisma.paymentHistory.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  /**
   * Public Webhook Endpoint: Verifies Stripe's `stripe-signature` header against
   * `STRIPE_WEBHOOK` and the raw request buffer, then idempotently synchronizes
   * `UserSubscription` and `PaymentHistory` across Stripe subscription & invoice events.
   */
  async handleWebhook(
    rawBody: Buffer | string | undefined,
    signature: string | string[] | undefined,
  ): Promise<{ received: boolean; eventType: string; handled: boolean }> {
    const stripe = this.requireStripe();
    const webhookSecret = this.configService.get('STRIPE_WEBHOOK', {
      infer: true,
    });

    if (!webhookSecret) {
      throw new InternalServerErrorException(
        'Stripe webhook secret (STRIPE_WEBHOOK) is not configured.',
      );
    }

    if (!rawBody) {
      throw new BadRequestException(
        'Raw request body is required for Stripe webhook signature verification.',
      );
    }

    const headerSignature = Array.isArray(signature) ? signature[0] : signature;
    if (!headerSignature) {
      throw new BadRequestException('Missing stripe-signature header.');
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(
        rawBody,
        headerSignature,
        webhookSecret,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Invalid webhook signature';
      throw new BadRequestException(
        `Webhook signature verification failed: ${message}`,
      );
    }

    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        await this.syncSubscriptionFromWebhook(
          subscription,
          event.type === 'customer.subscription.deleted',
        );
        return { received: true, eventType: event.type, handled: true };
      }

      case 'invoice.payment_succeeded':
      case 'invoice.paid': {
        const invoice = event.data.object;
        await this.handleInvoicePaymentSucceeded(invoice);
        return { received: true, eventType: event.type, handled: true };
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        await this.handleInvoicePaymentFailed(invoice);
        return { received: true, eventType: event.type, handled: true };
      }

      case 'payment_intent.succeeded': {
        const paymentIntent = event.data.object;
        await this.handlePaymentIntentEvent(paymentIntent, true);
        return { received: true, eventType: event.type, handled: true };
      }

      case 'payment_intent.payment_failed': {
        const paymentIntent = event.data.object;
        await this.handlePaymentIntentEvent(paymentIntent, false);
        return { received: true, eventType: event.type, handled: true };
      }

      default:
        this.logger.debug(`Unhandled Stripe webhook event: ${event.type}`);
        return { received: true, eventType: event.type, handled: false };
    }
  }

  // ---------------------------------------------------------------------------
  // Private Webhook & Stripe Synchronization Helpers
  // ---------------------------------------------------------------------------

  private async syncSubscriptionFromWebhook(
    stripeSub: Stripe.Subscription,
    isDeletedEvent: boolean,
  ) {
    const stripeCustomerId =
      typeof stripeSub.customer === 'string'
        ? stripeSub.customer
        : stripeSub.customer.id;
    const priceId = stripeSub.items?.data?.[0]?.price?.id ?? null;

    const existingSub = await this.prisma.userSubscription.findFirst({
      where: {
        OR: [
          { stripeSubscriptionId: stripeSub.id },
          { stripeCustomerId },
          ...(stripeSub.metadata?.userId
            ? [{ userId: stripeSub.metadata.userId }]
            : []),
        ],
      },
      select: { id: true, userId: true, planId: true },
    });

    const userId = existingSub?.userId ?? stripeSub.metadata?.userId ?? null;
    if (!userId) {
      this.logger.warn(
        `Skipping webhook ${stripeSub.id}: unable to resolve local UserSubscription or userId metadata.`,
      );
      return;
    }

    let resolvedPlanId = existingSub?.planId ?? null;
    if (priceId) {
      const planByPrice = await this.prisma.subscriptionPlan.findUnique({
        where: { stripePriceId: priceId },
        select: { id: true },
      });
      if (planByPrice) {
        resolvedPlanId = planByPrice.id;
      }
    }
    if (!resolvedPlanId && stripeSub.metadata?.planId) {
      resolvedPlanId = stripeSub.metadata.planId;
    }

    const { currentPeriodStart, currentPeriodEnd } =
      this.extractSubscriptionPeriod(stripeSub);
    const status = isDeletedEvent
      ? SubscriptionStatus.CANCELLED
      : this.mapStripeSubscriptionStatus(stripeSub.status);
    const cancelAtPeriodEnd = isDeletedEvent
      ? false
      : (stripeSub.cancel_at_period_end ?? false);

    await this.prisma.userSubscription.upsert({
      where: { userId },
      update: {
        planId: resolvedPlanId,
        status,
        stripeCustomerId,
        stripeSubscriptionId: stripeSub.id,
        currentPeriodStart,
        currentPeriodEnd,
        cancelAtPeriodEnd,
      },
      create: {
        userId,
        planId: resolvedPlanId,
        status,
        stripeCustomerId,
        stripeSubscriptionId: stripeSub.id,
        currentPeriodStart,
        currentPeriodEnd,
        cancelAtPeriodEnd,
      },
    });
  }

  private async handleInvoicePaymentSucceeded(invoice: Stripe.Invoice) {
    const stripeCustomerId =
      typeof invoice.customer === 'string'
        ? invoice.customer
        : (invoice.customer?.id ?? null);
    const stripeSubscriptionId = this.extractInvoiceSubscriptionId(invoice);
    const paymentIntentId = this.extractInvoicePaymentIntentId(invoice);

    const userSub = await this.findUserSubscriptionForInvoice(
      stripeSubscriptionId,
      stripeCustomerId,
      invoice,
    );

    if (!userSub) {
      this.logger.warn(
        `Skipping invoice.payment_succeeded ${invoice.id}: no matching UserSubscription found.`,
      );
      return;
    }

    const linePeriod = invoice.lines?.data?.[0]?.period;
    const periodStart = linePeriod?.start
      ? new Date(linePeriod.start * 1000)
      : undefined;
    const periodEnd = linePeriod?.end
      ? new Date(linePeriod.end * 1000)
      : undefined;

    if (userSub.status !== SubscriptionStatus.CANCELLED) {
      await this.prisma.userSubscription.update({
        where: { id: userSub.id },
        data: {
          status: SubscriptionStatus.ACTIVE,
          ...(stripeSubscriptionId && { stripeSubscriptionId }),
          ...(periodStart && { currentPeriodStart: periodStart }),
          ...(periodEnd && { currentPeriodEnd: periodEnd }),
        },
      });
    }

    const paidAtSeconds = invoice.status_transitions?.paid_at;
    await this.recordPaymentHistory({
      userId: userSub.userId,
      subscriptionId: userSub.id,
      amountCents: invoice.amount_paid ?? invoice.amount_due ?? 0,
      currency: (invoice.currency ?? 'usd').toUpperCase(),
      status: PaymentStatus.SUCCEEDED,
      stripePaymentIntentId: paymentIntentId,
      stripeInvoiceId: invoice.id,
      paidAt: paidAtSeconds ? new Date(paidAtSeconds * 1000) : new Date(),
    });
  }

  private async handleInvoicePaymentFailed(invoice: Stripe.Invoice) {
    const stripeCustomerId =
      typeof invoice.customer === 'string'
        ? invoice.customer
        : (invoice.customer?.id ?? null);
    const stripeSubscriptionId = this.extractInvoiceSubscriptionId(invoice);
    const paymentIntentId = this.extractInvoicePaymentIntentId(invoice);

    const userSub = await this.findUserSubscriptionForInvoice(
      stripeSubscriptionId,
      stripeCustomerId,
      invoice,
    );

    if (!userSub) {
      this.logger.warn(
        `Skipping invoice.payment_failed ${invoice.id}: no matching UserSubscription found.`,
      );
      return;
    }

    if (userSub.status !== SubscriptionStatus.CANCELLED) {
      await this.prisma.userSubscription.update({
        where: { id: userSub.id },
        data: {
          status: SubscriptionStatus.PAST_DUE,
        },
      });
    }

    await this.recordPaymentHistory({
      userId: userSub.userId,
      subscriptionId: userSub.id,
      amountCents: invoice.amount_due ?? 0,
      currency: (invoice.currency ?? 'usd').toUpperCase(),
      status: PaymentStatus.FAILED,
      stripePaymentIntentId: paymentIntentId,
      stripeInvoiceId: invoice.id,
      paidAt: null,
    });
  }

  private async handlePaymentIntentEvent(
    paymentIntent: Stripe.PaymentIntent,
    succeeded: boolean,
  ) {
    const existing = await this.prisma.paymentHistory.findUnique({
      where: { stripePaymentIntentId: paymentIntent.id },
      select: { id: true, userId: true, subscriptionId: true },
    });

    if (existing) {
      await this.prisma.paymentHistory.update({
        where: { id: existing.id },
        data: {
          status: succeeded ? PaymentStatus.SUCCEEDED : PaymentStatus.FAILED,
          amountCents: succeeded
            ? paymentIntent.amount_received || paymentIntent.amount
            : paymentIntent.amount,
          currency: paymentIntent.currency.toUpperCase(),
          paidAt: succeeded ? new Date() : null,
        },
      });
      return;
    }

    const userId = paymentIntent.metadata?.userId;
    if (!userId) {
      return;
    }

    const userSub = await this.prisma.userSubscription.findUnique({
      where: { userId },
      select: { id: true },
    });

    await this.recordPaymentHistory({
      userId,
      subscriptionId: userSub?.id ?? null,
      amountCents: succeeded
        ? paymentIntent.amount_received || paymentIntent.amount
        : paymentIntent.amount,
      currency: paymentIntent.currency.toUpperCase(),
      status: succeeded ? PaymentStatus.SUCCEEDED : PaymentStatus.FAILED,
      stripePaymentIntentId: paymentIntent.id,
      stripeInvoiceId: null,
      paidAt: succeeded ? new Date() : null,
    });
  }

  private async findUserSubscriptionForInvoice(
    stripeSubscriptionId: string | null,
    stripeCustomerId: string | null,
    invoice: Stripe.Invoice,
  ) {
    if (stripeSubscriptionId || stripeCustomerId) {
      const found = await this.prisma.userSubscription.findFirst({
        where: {
          OR: [
            ...(stripeSubscriptionId ? [{ stripeSubscriptionId }] : []),
            ...(stripeCustomerId ? [{ stripeCustomerId }] : []),
          ],
        },
        select: { id: true, userId: true, status: true },
      });
      if (found) {
        return found;
      }
    }

    const metaUserId =
      invoice.parent?.subscription_details?.metadata?.userId ?? null;
    if (metaUserId) {
      return this.prisma.userSubscription.findUnique({
        where: { userId: metaUserId },
        select: { id: true, userId: true, status: true },
      });
    }

    return null;
  }

  private async recordPaymentHistory(input: {
    userId: string;
    subscriptionId: string | null;
    amountCents: number;
    currency: string;
    status: PaymentStatus;
    stripePaymentIntentId: string | null;
    stripeInvoiceId: string | null;
    paidAt: Date | null;
  }) {
    if (input.stripePaymentIntentId) {
      return this.prisma.paymentHistory.upsert({
        where: { stripePaymentIntentId: input.stripePaymentIntentId },
        update: {
          subscriptionId: input.subscriptionId,
          amountCents: input.amountCents,
          currency: input.currency,
          status: input.status,
          stripeInvoiceId: input.stripeInvoiceId,
          paidAt: input.paidAt,
        },
        create: {
          userId: input.userId,
          subscriptionId: input.subscriptionId,
          amountCents: input.amountCents,
          currency: input.currency,
          status: input.status,
          stripePaymentIntentId: input.stripePaymentIntentId,
          stripeInvoiceId: input.stripeInvoiceId,
          paidAt: input.paidAt,
        },
        select: paymentHistorySelect,
      });
    }

    if (input.stripeInvoiceId) {
      const existingByInvoice = await this.prisma.paymentHistory.findFirst({
        where: { stripeInvoiceId: input.stripeInvoiceId },
        select: { id: true },
      });
      if (existingByInvoice) {
        return this.prisma.paymentHistory.update({
          where: { id: existingByInvoice.id },
          data: {
            subscriptionId: input.subscriptionId,
            amountCents: input.amountCents,
            currency: input.currency,
            status: input.status,
            paidAt: input.paidAt,
          },
          select: paymentHistorySelect,
        });
      }
    }

    return this.prisma.paymentHistory.create({
      data: {
        userId: input.userId,
        subscriptionId: input.subscriptionId,
        amountCents: input.amountCents,
        currency: input.currency,
        status: input.status,
        stripePaymentIntentId: input.stripePaymentIntentId,
        stripeInvoiceId: input.stripeInvoiceId,
        paidAt: input.paidAt,
      },
      select: paymentHistorySelect,
    });
  }

  private extractSubscriptionPeriod(stripeSub: Stripe.Subscription): {
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
  } {
    const firstItem = stripeSub.items?.data?.[0];
    const legacy = stripeSub as unknown as {
      current_period_start?: number;
      current_period_end?: number;
    };
    const startSec =
      firstItem?.current_period_start ?? legacy.current_period_start;
    const endSec = firstItem?.current_period_end ?? legacy.current_period_end;

    return {
      currentPeriodStart: startSec ? new Date(startSec * 1000) : null,
      currentPeriodEnd: endSec ? new Date(endSec * 1000) : null,
    };
  }

  private extractInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
    const subRef = invoice.parent?.subscription_details?.subscription;
    if (typeof subRef === 'string') {
      return subRef;
    }
    if (subRef && typeof subRef === 'object' && 'id' in subRef) {
      return subRef.id;
    }
    const legacySub = (invoice as unknown as { subscription?: string })
      .subscription;
    return typeof legacySub === 'string' ? legacySub : null;
  }

  private extractInvoicePaymentIntentId(
    invoice: Stripe.Invoice | null,
  ): string | null {
    if (!invoice) {
      return null;
    }
    const firstPaymentIntent =
      invoice.payments?.data?.[0]?.payment?.payment_intent;
    if (typeof firstPaymentIntent === 'string') {
      return firstPaymentIntent;
    }
    if (
      firstPaymentIntent &&
      typeof firstPaymentIntent === 'object' &&
      'id' in firstPaymentIntent
    ) {
      return firstPaymentIntent.id;
    }
    const legacyPi = (invoice as unknown as { payment_intent?: string })
      .payment_intent;
    return typeof legacyPi === 'string' ? legacyPi : null;
  }

  private mapStripeSubscriptionStatus(
    status: Stripe.Subscription.Status,
  ): SubscriptionStatus {
    switch (status) {
      case 'trialing':
        return SubscriptionStatus.TRIALING;
      case 'active':
        return SubscriptionStatus.ACTIVE;
      case 'past_due':
      case 'unpaid':
      case 'incomplete':
        return SubscriptionStatus.PAST_DUE;
      case 'incomplete_expired':
        return SubscriptionStatus.EXPIRED;
      case 'canceled':
      case 'paused':
      default:
        return SubscriptionStatus.CANCELLED;
    }
  }

  private requireStripe(): Stripe {
    if (!this.stripeClient) {
      throw new InternalServerErrorException(
        'Stripe is not configured on this server (missing STRIPE_SECRET_KEY).',
      );
    }
    return this.stripeClient;
  }

  private isStripeResourceMissingError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }
    const stripeErr = error as { code?: string; statusCode?: number };
    return (
      stripeErr.code === 'resource_missing' || stripeErr.statusCode === 404
    );
  }

  private rethrowMappedError(error: unknown, fallbackMessage: string): never {
    if (
      error instanceof BadRequestException ||
      error instanceof ConflictException ||
      error instanceof ForbiddenException ||
      error instanceof NotFoundException ||
      error instanceof InternalServerErrorException ||
      error instanceof BadGatewayException
    ) {
      throw error;
    }

    if (error && typeof error === 'object') {
      const stripeErr = error as {
        type?: string;
        message?: string;
        code?: string;
      };
      if (
        stripeErr.type === 'StripeCardError' ||
        stripeErr.type === 'StripeInvalidRequestError'
      ) {
        throw new BadRequestException(stripeErr.message ?? fallbackMessage);
      }
      if (stripeErr.type?.startsWith('Stripe')) {
        this.logger.error(
          `${fallbackMessage}: ${stripeErr.type} (${stripeErr.code ?? 'no-code'}) - ${stripeErr.message}`,
        );
        throw new BadGatewayException(
          stripeErr.message ?? 'Stripe billing service error',
        );
      }
    }

    throw error;
  }
}
