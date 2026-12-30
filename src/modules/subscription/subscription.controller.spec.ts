import type { RawBodyRequest, Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import type { Request } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
  type JwtPayload,
} from '../../common/index.js';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator.js';
import { ROLES_KEY } from '../../common/decorators/roles.decorator.js';
import { Role, SubscriptionTier } from '../../generated/prisma/client.js';
import { SubscriptionController } from './subscription.controller.js';
import { SubscriptionService } from './subscription.service.js';

describe('SubscriptionController', () => {
  let controller: SubscriptionController;
  const reflector = new Reflector();

  const subscriptionServiceMock = {
    getStripePublicConfig: vi.fn(),
    handleWebhook: vi.fn(),
    assignSubscriptionToUser: vi.fn(),
    getUserSubscription: vi.fn(),
    deleteMySubscription: vi.fn(),
    getMyPaymentHistory: vi.fn(),
    createIntoDb: vi.fn(),
    getAllSubscription: vi.fn(),
    getSubscriptionByIdFromDB: vi.fn(),
    updateIntoDb: vi.fn(),
    deleteIntoDb: vi.fn(),
  };

  const mockUser: JwtPayload = {
    sub: 'user-1',
    email: 'user@example.com',
    role: Role.USER,
  };

  const mockAdmin: JwtPayload = {
    sub: 'admin-1',
    email: 'admin@example.com',
    role: Role.ADMIN,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      controllers: [SubscriptionController],
      providers: [
        { provide: SubscriptionService, useValue: subscriptionServiceMock },
      ],
    })
      .overrideGuard(ApiKeyGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ApiAccessTokenGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<SubscriptionController>(SubscriptionController);
  });

  it('should enforce @Public on webhook and Role.ADMIN on plan write routes', () => {
    const getHandler = (name: keyof SubscriptionController): Type<unknown> =>
      Object.getOwnPropertyDescriptor(SubscriptionController.prototype, name)
        ?.value as Type<unknown>;

    const webhookPublic = reflector.get<boolean>(
      IS_PUBLIC_KEY,
      getHandler('handleWebhook'),
    );
    expect(webhookPublic).toBe(true);

    expect(
      reflector.get<Role[]>(ROLES_KEY, getHandler('createIntoDb')),
    ).toEqual([Role.ADMIN]);
    expect(reflector.get<Role[]>(ROLES_KEY, getHandler('updateIntoDb'))).toEqual(
      [Role.ADMIN],
    );
    expect(reflector.get<Role[]>(ROLES_KEY, getHandler('deleteIntoDb'))).toEqual(
      [Role.ADMIN],
    );
  });

  it('delegates admin plan management endpoints', async () => {
    await controller.createIntoDb({
      name: 'Pro',
      tier: SubscriptionTier.PRO,
      priceCents: 1999,
    });
    expect(subscriptionServiceMock.createIntoDb).toHaveBeenCalledWith({
      name: 'Pro',
      tier: SubscriptionTier.PRO,
      priceCents: 1999,
    });

    await controller.updateIntoDb('plan-1', { priceCents: 2499 });
    expect(subscriptionServiceMock.updateIntoDb).toHaveBeenCalledWith(
      'plan-1',
      { priceCents: 2499 },
    );

    await controller.deleteIntoDb('plan-1');
    expect(subscriptionServiceMock.deleteIntoDb).toHaveBeenCalledWith('plan-1');
  });

  it('delegates user subscription, billing, config, and webhook endpoints', async () => {
    controller.getStripeConfig();
    expect(subscriptionServiceMock.getStripePublicConfig).toHaveBeenCalled();

    await controller.getAllSubscription({ page: 1, limit: 10 }, mockAdmin);
    expect(subscriptionServiceMock.getAllSubscription).toHaveBeenCalledWith(
      { page: 1, limit: 10 },
      Role.ADMIN,
    );

    await controller.getSubscriptionByIdFromDB('plan-1', mockUser);
    expect(
      subscriptionServiceMock.getSubscriptionByIdFromDB,
    ).toHaveBeenCalledWith('plan-1', Role.USER);

    await controller.assignSubscriptionToUser(
      { planId: 'plan-1', paymentMethodId: 'pm_card_visa' },
      mockUser,
    );
    expect(
      subscriptionServiceMock.assignSubscriptionToUser,
    ).toHaveBeenCalledWith('user-1', {
      planId: 'plan-1',
      paymentMethodId: 'pm_card_visa',
    });

    await controller.getUserSubscription(mockUser);
    expect(subscriptionServiceMock.getUserSubscription).toHaveBeenCalledWith(
      'user-1',
    );

    await controller.deleteMySubscription({ immediate: false }, mockUser);
    expect(subscriptionServiceMock.deleteMySubscription).toHaveBeenCalledWith(
      'user-1',
      { immediate: false },
    );

    await controller.getMyPaymentHistory({ page: 1, limit: 5 }, mockUser);
    expect(subscriptionServiceMock.getMyPaymentHistory).toHaveBeenCalledWith(
      'user-1',
      { page: 1, limit: 5 },
    );

    const mockReq = {
      rawBody: Buffer.from('{"id":"evt_1"}'),
      body: {},
    } as unknown as RawBodyRequest<Request>;

    await controller.handleWebhook(mockReq, 't=1,v1=sig');
    expect(subscriptionServiceMock.handleWebhook).toHaveBeenCalledWith(
      mockReq.rawBody,
      't=1,v1=sig',
    );
  });
});
