import { z } from 'zod';
import {
  PaymentStatus,
  SubscriptionTier,
} from '../../../generated/prisma/client.js';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const emptyStringToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const booleanQuerySchema = z.preprocess((value) => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}, z.boolean().optional());

export const uuidParamSchema = z
  .string()
  .uuid('Parameter id must be a valid UUID');

export const subscriptionIntervalEnum = z.enum(['month', 'year', 'week', 'day']);

/**
 * Schema for Admin creation of a SubscriptionPlan (and synced Stripe Product + Price).
 * Note: Defaults (`currency`, `interval`, `features`, `isActive`) are applied in the service
 * so schemas remain clean and partial updates never overwrite fields with Zod defaults.
 */
export const createSubscriptionPlanSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, 'Plan name is required')
    .max(120, 'Plan name must not exceed 120 characters'),
  tier: z.nativeEnum(SubscriptionTier),
  description: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .max(1000, 'Description must not exceed 1000 characters')
      .nullable()
      .optional(),
  ),
  priceCents: z
    .number()
    .int('priceCents must be an integer in smallest currency unit (e.g. cents)')
    .min(0, 'priceCents cannot be negative')
    .max(100_000_000, 'priceCents exceeds maximum allowed amount'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'currency must be a 3-letter ISO code (e.g. USD)')
    .optional(),
  interval: subscriptionIntervalEnum.optional(),
  features: z
    .array(z.string().trim().min(1).max(200))
    .max(50, 'Cannot attach more than 50 feature items')
    .optional(),
  maxClients: z
    .number()
    .int('maxClients must be an integer')
    .min(1, 'maxClients must be at least 1')
    .max(1_000_000)
    .nullable()
    .optional(),
  isActive: z.boolean().optional(),
});

export type CreateSubscriptionPlanInput = z.infer<
  typeof createSubscriptionPlanSchema
>;

/**
 * Schema for Admin partial updates on an existing SubscriptionPlan.
 * No fields use `.default()` to guarantee partial updates preserve untouched DB values.
 */
export const updateSubscriptionPlanSchema = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1, 'Plan name cannot be empty')
      .max(120, 'Plan name must not exceed 120 characters')
      .optional(),
    tier: z.nativeEnum(SubscriptionTier).optional(),
    description: z.preprocess(
      emptyStringToNull,
      z
        .string()
        .trim()
        .max(1000, 'Description must not exceed 1000 characters')
        .nullable()
        .optional(),
    ),
    priceCents: z
      .number()
      .int('priceCents must be an integer in smallest currency unit (e.g. cents)')
      .min(0, 'priceCents cannot be negative')
      .max(100_000_000, 'priceCents exceeds maximum allowed amount')
      .optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'currency must be a 3-letter ISO code (e.g. USD)')
      .optional(),
    interval: subscriptionIntervalEnum.optional(),
    features: z
      .array(z.string().trim().min(1).max(200))
      .max(50, 'Cannot attach more than 50 feature items')
      .optional(),
    maxClients: z
      .number()
      .int('maxClients must be an integer')
      .min(1, 'maxClients must be at least 1')
      .max(1_000_000)
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type UpdateSubscriptionPlanInput = z.infer<
  typeof updateSubscriptionPlanSchema
>;

/**
 * Schema for listing SubscriptionPlans with pagination, search, tier/interval filters, and sorting.
 */
export const querySubscriptionPlanSchema = z.strictObject({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  searchTerm: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().max(100).optional(),
  ),
  tier: z.nativeEnum(SubscriptionTier).optional(),
  interval: subscriptionIntervalEnum.optional(),
  isActive: booleanQuerySchema,
  includeInactive: booleanQuerySchema,
  sortBy: z
    .enum(['priceCents', 'name', 'tier', 'createdAt', 'updatedAt'])
    .optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

export type QuerySubscriptionPlanInput = z.infer<
  typeof querySubscriptionPlanSchema
>;

/**
 * Schema for assigning (purchasing or switching) a SubscriptionPlan for the authenticated user.
 * `paymentMethodId` is created client-side using `STRIPE_PUBLISHED_KEY`.
 */
export const assignSubscriptionSchema = z.strictObject({
  planId: z.string().uuid('planId must be a valid UUID'),
  paymentMethodId: z
    .string()
    .trim()
    .min(3, 'paymentMethodId is required')
    .max(255, 'paymentMethodId is too long'),
});

export type AssignSubscriptionInput = z.infer<typeof assignSubscriptionSchema>;

/**
 * Schema for cancelling the authenticated user's own subscription.
 * Supports empty request body (defaults to period-end cancellation) or `{ immediate: true }`.
 */
export const cancelMySubscriptionSchema = z.preprocess(
  (value) => (value === undefined ? {} : value),
  z.strictObject({
    immediate: z.boolean().optional(),
  }),
);

export type CancelMySubscriptionInput = z.infer<
  typeof cancelMySubscriptionSchema
>;

/**
 * Schema for querying the authenticated user's paginated Stripe PaymentHistory.
 */
export const queryPaymentHistorySchema = z.strictObject({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.nativeEnum(PaymentStatus).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

export type QueryPaymentHistoryInput = z.infer<
  typeof queryPaymentHistorySchema
>;
