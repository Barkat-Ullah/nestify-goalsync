import type { Prisma } from '../../generated/prisma/client.js';

export const subscriptionPlanSelect = {
  id: true,
  name: true,
  tier: true,
  description: true,
  priceCents: true,
  currency: true,
  interval: true,
  stripePriceId: true,
  features: true,
  maxClients: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SubscriptionPlanSelect;

export const paymentHistorySelect = {
  id: true,
  userId: true,
  subscriptionId: true,
  amountCents: true,
  currency: true,
  status: true,
  stripePaymentIntentId: true,
  stripeInvoiceId: true,
  paidAt: true,
  createdAt: true,
} satisfies Prisma.PaymentHistorySelect;

export const userSubscriptionSelect = {
  id: true,
  userId: true,
  planId: true,
  status: true,
  stripeCustomerId: true,
  stripeSubscriptionId: true,
  currentPeriodStart: true,
  currentPeriodEnd: true,
  cancelAtPeriodEnd: true,
  createdAt: true,
  updatedAt: true,
  plan: {
    select: subscriptionPlanSelect,
  },
} satisfies Prisma.UserSubscriptionSelect;
