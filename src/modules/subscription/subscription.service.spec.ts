import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvConfig } from '../../config/env.schema.js';
import {
  PaymentStatus,
  Role,
  SubscriptionStatus,
  SubscriptionTier,
  UserStatus,
} from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import {
  cancelMySubscriptionSchema,
  updateSubscriptionPlanSchema,
} from './dto/subscription.schema.js';
import { SubscriptionService } from './subscription.service.js';

const WEBHOOK_SECRET = 'whsec_test_local_signing_secret_12345';

function createConfigMock(overrides: Partial<Record<keyof EnvConfig, unknown>> = {}) {
  const values: Record<string, unknown> = {
    STRIPE_PUBLISHED_KEY: 'pk_test_12345',
    STRIPE_SECRET_KEY: 'sk_test_12345',
    STRIPE_WEBHOOK: WEBHOOK_SECRET,
    ...overrides,
  };
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService<EnvConfig, true>;
}

describe('SubscriptionService', () => {
  let service: SubscriptionService;
  let prismaMock: {
    subscriptionPlan: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    user: {
      findUnique: ReturnType<typeof vi.fn>;
    };
    userSubscription: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    paymentHistory: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
  };

  let stripeMock: {
    products: {
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    prices: {
      create: ReturnType<typeof vi.fn>;
      retrieve: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    customers: {
      create: ReturnType<typeof vi.fn>;
      retrieve: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    paymentMethods: {
      retrieve: ReturnType<typeof vi.fn>;
      attach: ReturnType<typeof vi.fn>;
    };
    subscriptions: {
      create: ReturnType<typeof vi.fn>;
      retrieve: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      cancel: ReturnType<typeof vi.fn>;
    };
    paymentIntents: {
      retrieve: ReturnType<typeof vi.fn>;
    };
    webhooks: {
      constructEvent: ReturnType<typeof vi.fn>;
    };
  };

  const realStripeForCrypto = new Stripe('sk_test_crypto_helper');

  const samplePlan = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Pro Plan',
    tier: SubscriptionTier.PRO,
    description: 'Unlimited goals and analytics',
    priceCents: 1999,
    currency: 'USD',
    interval: 'month',
    stripePriceId: 'price_pro_v1',
    features: ['Unlimited Goals', 'Analytics'],
    maxClients: 50,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    vi.clearAllMocks();

    prismaMock = {
      subscriptionPlan: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
      },
      userSubscription: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
      },
      paymentHistory: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
      },
    };

    stripeMock = {
      products: {
        create: vi.fn(),
        update: vi.fn(),
      },
      prices: {
        create: vi.fn(),
        retrieve: vi.fn(),
        update: vi.fn(),
      },
      customers: {
        create: vi.fn(),
        retrieve: vi.fn(),
        update: vi.fn(),
      },
      paymentMethods: {
        retrieve: vi.fn(),
        attach: vi.fn(),
      },
      subscriptions: {
        create: vi.fn(),
        retrieve: vi.fn(),
        update: vi.fn(),
        cancel: vi.fn(),
      },
      paymentIntents: {
        retrieve: vi.fn(),
      },
      webhooks: {
        constructEvent: vi.fn((payload, header, secret) =>
          realStripeForCrypto.webhooks.constructEvent(payload, header, secret),
        ),
      },
    };

    service = new SubscriptionService(
      prismaMock as unknown as PrismaService,
      createConfigMock(),
    );
    Reflect.set(service, 'stripeClient', stripeMock);
  });

  describe('getStripePublicConfig', () => {
    it('returns publishable key and configuration flags', () => {
      expect(service.getStripePublicConfig()).toEqual({
        publishableKey: 'pk_test_12345',
        isStripeConfigured: true,
        isWebhookConfigured: true,
      });
    });
  });

  describe('createIntoDb', () => {
    it('creates Stripe Product + Price, sets default_price, and saves SubscriptionPlan', async () => {
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(null);
      stripeMock.products.create.mockResolvedValue({ id: 'prod_123' });
      stripeMock.prices.create.mockResolvedValue({ id: 'price_pro_v1' });
      stripeMock.products.update.mockResolvedValue({ id: 'prod_123' });
      prismaMock.subscriptionPlan.create.mockResolvedValue(samplePlan);

      const result = await service.createIntoDb({
        name: 'Pro Plan',
        tier: SubscriptionTier.PRO,
        description: 'Unlimited goals and analytics',
        priceCents: 1999,
        currency: 'USD',
        interval: 'month',
        features: ['Unlimited Goals', 'Analytics'],
        maxClients: 50,
      });

      expect(stripeMock.products.create).toHaveBeenCalledWith({
        name: 'Pro Plan',
        description: 'Unlimited goals and analytics',
        active: true,
        metadata: { tier: SubscriptionTier.PRO, maxClients: '50' },
      });
      expect(stripeMock.prices.create).toHaveBeenCalledWith({
        product: 'prod_123',
        unit_amount: 1999,
        currency: 'usd',
        recurring: { interval: 'month' },
        active: true,
        nickname: 'Pro Plan (PRO / month)',
        metadata: { tier: SubscriptionTier.PRO },
      });
      expect(stripeMock.products.update).toHaveBeenCalledWith('prod_123', {
        default_price: 'price_pro_v1',
      });
      expect(prismaMock.subscriptionPlan.create).toHaveBeenCalled();
      expect(result).toEqual(samplePlan);
    });

    it('throws ConflictException before touching Stripe if tier already exists', async () => {
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
        id: samplePlan.id,
        isActive: false,
      });

      await expect(
        service.createIntoDb({
          name: 'Pro Plan',
          tier: SubscriptionTier.PRO,
          priceCents: 1999,
        }),
      ).rejects.toThrow(ConflictException);
      expect(stripeMock.products.create).not.toHaveBeenCalled();
    });

    it('deactivates created Stripe Price and Product if database insert fails', async () => {
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(null);
      stripeMock.products.create.mockResolvedValue({ id: 'prod_err' });
      stripeMock.prices.create.mockResolvedValue({ id: 'price_err' });
      stripeMock.products.update.mockResolvedValue({ id: 'prod_err' });
      stripeMock.prices.update.mockResolvedValue({ id: 'price_err' });
      prismaMock.subscriptionPlan.create.mockRejectedValue(
        new Error('DB write failed'),
      );

      await expect(
        service.createIntoDb({
          name: 'Elite',
          tier: SubscriptionTier.ELITE,
          priceCents: 4999,
        }),
      ).rejects.toThrow('DB write failed');

      expect(stripeMock.prices.update).toHaveBeenCalledWith('price_err', {
        active: false,
      });
      expect(stripeMock.products.update).toHaveBeenCalledWith('prod_err', {
        active: false,
      });
    });

    it('throws InternalServerErrorException if STRIPE_SECRET_KEY is not configured', async () => {
      const unconfigured = new SubscriptionService(
        prismaMock as unknown as PrismaService,
        createConfigMock({ STRIPE_SECRET_KEY: undefined }),
      );

      await expect(
        unconfigured.createIntoDb({
          name: 'Basic',
          tier: SubscriptionTier.BASIC,
          priceCents: 999,
        }),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });

  describe('getAllSubscription & getSubscriptionByIdFromDB', () => {
    it('restricts non-admin callers to isActive: true plans', async () => {
      prismaMock.subscriptionPlan.findMany.mockResolvedValue([samplePlan]);
      prismaMock.subscriptionPlan.count.mockResolvedValue(1);

      const res = await service.getAllSubscription(
        { includeInactive: true, isActive: false, page: 1, limit: 10 },
        Role.USER,
      );

      expect(prismaMock.subscriptionPlan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isActive: true },
        }),
      );
      expect(res.meta.total).toBe(1);
    });

    it('allows admin callers to filter inactive plans', async () => {
      prismaMock.subscriptionPlan.findMany.mockResolvedValue([]);
      prismaMock.subscriptionPlan.count.mockResolvedValue(0);

      await service.getAllSubscription({ isActive: false }, Role.ADMIN);

      expect(prismaMock.subscriptionPlan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isActive: false },
        }),
      );
    });

    it('hides inactive plan from non-admin detail view while exposing to admin', async () => {
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
        ...samplePlan,
        isActive: false,
      });

      await expect(
        service.getSubscriptionByIdFromDB(samplePlan.id, Role.USER),
      ).rejects.toThrow(NotFoundException);

      const adminView = await service.getSubscriptionByIdFromDB(
        samplePlan.id,
        Role.ADMIN,
      );
      expect(adminView.isActive).toBe(false);
    });
  });

  describe('updateIntoDb', () => {
    it('updates Product without rotating Price when only metadata fields change', async () => {
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(samplePlan);
      stripeMock.prices.retrieve.mockResolvedValue({
        id: 'price_pro_v1',
        product: 'prod_123',
      });
      stripeMock.products.update.mockResolvedValue({ id: 'prod_123' });
      prismaMock.subscriptionPlan.update.mockResolvedValue({
        ...samplePlan,
        name: 'Pro Plus',
      });

      const updated = await service.updateIntoDb(samplePlan.id, {
        name: 'Pro Plus',
      });

      expect(stripeMock.products.update).toHaveBeenCalledWith(
        'prod_123',
        expect.objectContaining({ name: 'Pro Plus' }),
      );
      expect(stripeMock.prices.create).not.toHaveBeenCalled();
      expect(updated.name).toBe('Pro Plus');
    });

    it('creates a new immutable Stripe Price and archives old Price when priceCents changes', async () => {
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(samplePlan);
      stripeMock.prices.retrieve.mockResolvedValue({
        id: 'price_pro_v1',
        product: 'prod_123',
      });
      stripeMock.products.update.mockResolvedValue({ id: 'prod_123' });
      stripeMock.prices.create.mockResolvedValue({ id: 'price_pro_v2' });
      stripeMock.prices.update.mockResolvedValue({
        id: 'price_pro_v1',
        active: false,
      });
      prismaMock.subscriptionPlan.update.mockResolvedValue({
        ...samplePlan,
        priceCents: 2499,
        stripePriceId: 'price_pro_v2',
      });

      const updated = await service.updateIntoDb(samplePlan.id, {
        priceCents: 2499,
      });

      expect(stripeMock.prices.create).toHaveBeenCalledWith(
        expect.objectContaining({
          product: 'prod_123',
          unit_amount: 2499,
          currency: 'usd',
          recurring: { interval: 'month' },
        }),
      );
      expect(stripeMock.products.update).toHaveBeenCalledWith('prod_123', {
        default_price: 'price_pro_v2',
      });
      expect(stripeMock.prices.update).toHaveBeenCalledWith('price_pro_v1', {
        active: false,
      });
      expect(updated.stripePriceId).toBe('price_pro_v2');
    });

    it('validates partial update schema does not inject defaults or allow empty/unknown payloads', () => {
      expect(updateSubscriptionPlanSchema.parse({ name: 'Only Name' })).toEqual({
        name: 'Only Name',
      });
      expect(updateSubscriptionPlanSchema.safeParse({}).success).toBe(false);
      expect(
        updateSubscriptionPlanSchema.safeParse({ unknownField: 123 }).success,
      ).toBe(false);
    });
  });

  describe('deleteIntoDb (soft delete)', () => {
    it('archives Stripe Price & Product and soft-deletes SubscriptionPlan via isActive: false', async () => {
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(samplePlan);
      stripeMock.prices.retrieve.mockResolvedValue({
        id: 'price_pro_v1',
        product: 'prod_123',
        active: true,
      });
      stripeMock.prices.update.mockResolvedValue({ active: false });
      stripeMock.products.update.mockResolvedValue({ active: false });
      prismaMock.subscriptionPlan.update.mockResolvedValue({
        ...samplePlan,
        isActive: false,
      });

      const deleted = await service.deleteIntoDb(samplePlan.id);

      expect(stripeMock.prices.update).toHaveBeenCalledWith('price_pro_v1', {
        active: false,
      });
      expect(stripeMock.products.update).toHaveBeenCalledWith('prod_123', {
        active: false,
      });
      expect(prismaMock.subscriptionPlan.update).toHaveBeenCalledWith({
        where: { id: samplePlan.id },
        data: { isActive: false },
        select: expect.any(Object),
      });
      expect(deleted.isActive).toBe(false);
    });
  });

  describe('assignSubscriptionToUser', () => {
    const activeUser = {
      id: 'user-1',
      email: 'user@example.com',
      fullName: 'Test User',
      status: UserStatus.ACTIVE,
      deletedAt: null,
    };

    it('rejects suspended/inactive user accounts with ForbiddenException', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        ...activeUser,
        status: UserStatus.SUSPENDED,
      });
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(samplePlan);
      prismaMock.userSubscription.findUnique.mockResolvedValue(null);

      await expect(
        service.assignSubscriptionToUser('user-1', {
          planId: samplePlan.id,
          paymentMethodId: 'pm_card_visa',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('creates Stripe Customer, attaches PaymentMethod, creates Subscription, and records PaymentHistory', async () => {
      prismaMock.user.findUnique.mockResolvedValue(activeUser);
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(samplePlan);
      prismaMock.userSubscription.findUnique.mockResolvedValue(null);

      stripeMock.customers.create.mockResolvedValue({ id: 'cus_123' });
      prismaMock.userSubscription.upsert
        .mockResolvedValueOnce({
          id: 'sub_db_1',
          userId: 'user-1',
          stripeCustomerId: 'cus_123',
        })
        .mockResolvedValueOnce({
          id: 'sub_db_1',
          userId: 'user-1',
          planId: samplePlan.id,
          status: SubscriptionStatus.ACTIVE,
          stripeCustomerId: 'cus_123',
          stripeSubscriptionId: 'sub_stripe_1',
          plan: samplePlan,
        });

      stripeMock.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_card_visa',
        customer: null,
      });
      stripeMock.paymentMethods.attach.mockResolvedValue({
        id: 'pm_card_visa',
        customer: 'cus_123',
      });
      stripeMock.customers.update.mockResolvedValue({ id: 'cus_123' });

      stripeMock.subscriptions.create.mockResolvedValue({
        id: 'sub_stripe_1',
        status: 'active',
        cancel_at_period_end: false,
        items: {
          data: [
            {
              id: 'si_1',
              current_period_start: 1735689600,
              current_period_end: 1738368000,
            },
          ],
        },
        latest_invoice: {
          id: 'in_1',
          status: 'paid',
          amount_paid: 1999,
          currency: 'usd',
          status_transitions: { paid_at: 1735689605 },
          payments: {
            data: [{ payment: { payment_intent: 'pi_1' } }],
          },
          confirmation_secret: { client_secret: 'pi_1_secret' },
        },
      });

      prismaMock.paymentHistory.upsert.mockResolvedValue({
        id: 'pay_db_1',
        status: PaymentStatus.SUCCEEDED,
        amountCents: 1999,
        stripePaymentIntentId: 'pi_1',
        stripeInvoiceId: 'in_1',
      });

      const result = await service.assignSubscriptionToUser('user-1', {
        planId: samplePlan.id,
        paymentMethodId: 'pm_card_visa',
      });

      expect(stripeMock.customers.create).toHaveBeenCalled();
      expect(stripeMock.paymentMethods.attach).toHaveBeenCalledWith(
        'pm_card_visa',
        { customer: 'cus_123' },
      );
      expect(stripeMock.subscriptions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          customer: 'cus_123',
          items: [{ price: 'price_pro_v1' }],
          default_payment_method: 'pm_card_visa',
          payment_behavior: 'allow_incomplete',
        }),
      );
      expect(result.subscription.status).toBe(SubscriptionStatus.ACTIVE);
      expect(result.payment?.status).toBe(PaymentStatus.SUCCEEDED);
      expect(result.stripe.requiresAction).toBe(false);
      expect(result.stripe.clientSecret).toBeNull();
    });

    it('returns requiresAction and clientSecret when 3DS confirmation is required', async () => {
      prismaMock.user.findUnique.mockResolvedValue(activeUser);
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(samplePlan);
      prismaMock.userSubscription.findUnique.mockResolvedValue({
        id: 'sub_db_1',
        userId: 'user-1',
        planId: null,
        status: SubscriptionStatus.TRIALING,
        stripeCustomerId: 'cus_existing',
        stripeSubscriptionId: null,
        cancelAtPeriodEnd: false,
      });

      stripeMock.customers.retrieve.mockResolvedValue({ id: 'cus_existing' });
      stripeMock.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_3ds',
        customer: null,
      });
      stripeMock.paymentMethods.attach.mockResolvedValue({ id: 'pm_3ds' });
      stripeMock.customers.update.mockResolvedValue({ id: 'cus_existing' });

      stripeMock.subscriptions.create.mockResolvedValue({
        id: 'sub_3ds',
        status: 'incomplete',
        cancel_at_period_end: false,
        items: { data: [] },
        latest_invoice: {
          id: 'in_3ds',
          status: 'open',
          amount_due: 1999,
          currency: 'usd',
          payments: { data: [{ payment: { payment_intent: 'pi_3ds' } }] },
          confirmation_secret: { client_secret: 'pi_3ds_secret' },
        },
      });
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: 'pi_3ds',
        status: 'requires_action',
        client_secret: 'pi_3ds_secret',
        last_payment_error: null,
      });
      prismaMock.userSubscription.upsert.mockResolvedValue({
        id: 'sub_db_1',
        status: SubscriptionStatus.PAST_DUE,
      });
      prismaMock.paymentHistory.upsert.mockResolvedValue({
        id: 'pay_pending',
        status: PaymentStatus.PENDING,
      });

      const result = await service.assignSubscriptionToUser('user-1', {
        planId: samplePlan.id,
        paymentMethodId: 'pm_3ds',
      });

      expect(result.stripe.requiresAction).toBe(true);
      expect(result.stripe.clientSecret).toBe('pi_3ds_secret');
      expect(result.payment?.status).toBe(PaymentStatus.PENDING);
    });

    it('rejects assigning a paymentMethod belonging to another Stripe customer', async () => {
      prismaMock.user.findUnique.mockResolvedValue(activeUser);
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue(samplePlan);
      prismaMock.userSubscription.findUnique.mockResolvedValue({
        id: 'sub_db_1',
        userId: 'user-1',
        planId: null,
        status: SubscriptionStatus.TRIALING,
        stripeCustomerId: 'cus_mine',
        stripeSubscriptionId: null,
      });
      stripeMock.customers.retrieve.mockResolvedValue({ id: 'cus_mine' });
      stripeMock.paymentMethods.retrieve.mockResolvedValue({
        id: 'pm_other',
        customer: 'cus_someone_else',
      });

      await expect(
        service.assignSubscriptionToUser('user-1', {
          planId: samplePlan.id,
          paymentMethodId: 'pm_other',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getUserSubscription & deleteMySubscription', () => {
    it('computes trial and active access summary correctly', async () => {
      const futureTrialEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'user@example.com',
        fullName: 'User',
        isApproved: true,
        trialStartsAt: new Date(),
        trialEndsAt: futureTrialEnd,
      });
      prismaMock.userSubscription.findUnique.mockResolvedValue(null);

      const summary = await service.getUserSubscription('user-1');

      expect(summary.trial.isTrialActive).toBe(true);
      expect(summary.access.hasAccess).toBe(true);
      expect(summary.access.accessSource).toBe('FREE_TRIAL');
    });

    it('schedules period-end cancellation by default and immediate cancellation when requested', async () => {
      prismaMock.userSubscription.findUnique.mockResolvedValue({
        id: 'sub_db_1',
        userId: 'user-1',
        status: SubscriptionStatus.ACTIVE,
        stripeSubscriptionId: 'sub_stripe_1',
        cancelAtPeriodEnd: false,
      });
      stripeMock.subscriptions.update.mockResolvedValue({
        id: 'sub_stripe_1',
        status: 'active',
        cancel_at_period_end: true,
        items: { data: [] },
      });
      prismaMock.userSubscription.update.mockResolvedValue({
        id: 'sub_db_1',
        status: SubscriptionStatus.ACTIVE,
        cancelAtPeriodEnd: true,
      });

      const periodEndRes = await service.deleteMySubscription(
        'user-1',
        cancelMySubscriptionSchema.parse(undefined),
      );
      expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
        'sub_stripe_1',
        { cancel_at_period_end: true },
      );
      expect(periodEndRes.cancelAtPeriodEnd).toBe(true);

      stripeMock.subscriptions.cancel.mockResolvedValue({
        id: 'sub_stripe_1',
        status: 'canceled',
      });
      prismaMock.userSubscription.update.mockResolvedValue({
        id: 'sub_db_1',
        status: SubscriptionStatus.CANCELLED,
        cancelAtPeriodEnd: false,
      });

      const immediateRes = await service.deleteMySubscription('user-1', {
        immediate: true,
      });
      expect(stripeMock.subscriptions.cancel).toHaveBeenCalledWith(
        'sub_stripe_1',
      );
      expect(immediateRes.status).toBe(SubscriptionStatus.CANCELLED);
    });
  });

  describe('handleWebhook', () => {
    it('verifies real Stripe webhook signature and processes invoice.payment_succeeded', async () => {
      const payload = JSON.stringify({
        id: 'evt_test_paid',
        object: 'event',
        type: 'invoice.payment_succeeded',
        data: {
          object: {
            id: 'in_wh_1',
            object: 'invoice',
            customer: 'cus_123',
            amount_paid: 1999,
            amount_due: 1999,
            currency: 'usd',
            status_transitions: { paid_at: 1735689600 },
            parent: {
              subscription_details: {
                subscription: 'sub_stripe_1',
              },
            },
            payments: {
              data: [{ payment: { payment_intent: 'pi_wh_1' } }],
            },
            lines: {
              data: [{ period: { start: 1735689600, end: 1738368000 } }],
            },
          },
        },
      });

      const sig = realStripeForCrypto.webhooks.generateTestHeaderString({
        payload,
        secret: WEBHOOK_SECRET,
      });

      prismaMock.userSubscription.findFirst.mockResolvedValue({
        id: 'sub_db_1',
        userId: 'user-1',
        status: SubscriptionStatus.TRIALING,
      });
      prismaMock.userSubscription.update.mockResolvedValue({
        id: 'sub_db_1',
        status: SubscriptionStatus.ACTIVE,
      });
      prismaMock.paymentHistory.upsert.mockResolvedValue({
        id: 'pay_wh_1',
        status: PaymentStatus.SUCCEEDED,
      });

      const res = await service.handleWebhook(Buffer.from(payload), sig);

      expect(res).toEqual({
        received: true,
        eventType: 'invoice.payment_succeeded',
        handled: true,
      });
      expect(prismaMock.userSubscription.update).toHaveBeenCalledWith({
        where: { id: 'sub_db_1' },
        data: expect.objectContaining({ status: SubscriptionStatus.ACTIVE }),
      });
      expect(prismaMock.paymentHistory.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { stripePaymentIntentId: 'pi_wh_1' },
        }),
      );
    });

    it('synchronizes customer.subscription.deleted webhook event', async () => {
      const payload = JSON.stringify({
        id: 'evt_test_sub_del',
        object: 'event',
        type: 'customer.subscription.deleted',
        data: {
          object: {
            id: 'sub_stripe_1',
            object: 'subscription',
            customer: 'cus_123',
            status: 'canceled',
            cancel_at_period_end: false,
            metadata: { userId: 'user-1' },
            items: {
              data: [
                {
                  price: { id: 'price_pro_v1' },
                  current_period_start: 1735689600,
                  current_period_end: 1738368000,
                },
              ],
            },
          },
        },
      });

      const sig = realStripeForCrypto.webhooks.generateTestHeaderString({
        payload,
        secret: WEBHOOK_SECRET,
      });

      prismaMock.userSubscription.findFirst.mockResolvedValue({
        id: 'sub_db_1',
        userId: 'user-1',
        planId: samplePlan.id,
      });
      prismaMock.subscriptionPlan.findUnique.mockResolvedValue({
        id: samplePlan.id,
      });
      prismaMock.userSubscription.upsert.mockResolvedValue({
        id: 'sub_db_1',
        status: SubscriptionStatus.CANCELLED,
      });

      const res = await service.handleWebhook(Buffer.from(payload), sig);

      expect(res.handled).toBe(true);
      expect(prismaMock.userSubscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1' },
          update: expect.objectContaining({
            status: SubscriptionStatus.CANCELLED,
            cancelAtPeriodEnd: false,
          }),
        }),
      );
    });

    it('rejects invalid Stripe webhook signature', async () => {
      await expect(
        service.handleWebhook(Buffer.from('{}'), 't=123,v1=invalid_signature'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
