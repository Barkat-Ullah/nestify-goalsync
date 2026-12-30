import { z } from 'zod';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const emptyStringToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const isoDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

export const uuidParamSchema = z
  .string()
  .uuid('Parameter id must be a valid UUID');

/**
 * Schema for logging or upserting a user's DailyProgress snapshot for a date
 * (defaults to today in UTC when `date` is omitted).
 */
export const upsertDailyProgressSchema = z.strictObject({
  date: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
  goalsWorkedOn: z.number().int().min(0).max(500).optional(),
  meetingsLogged: z.number().int().min(0).max(500).optional(),
  tasksCompleted: z.number().int().min(0).max(5000).optional(),
  tasksTotal: z.number().int().min(0).max(5000).optional(),
  productivityScore: z.number().int().min(0).max(100).optional(),
  notes: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000, 'Notes must not exceed 2000 characters').nullable().optional(),
  ),
});

export type UpsertDailyProgressInput = z.infer<
  typeof upsertDailyProgressSchema
>;

/**
 * Schema for partially updating an existing DailyProgress entry by ID.
 */
export const updateDailyProgressSchema = z
  .strictObject({
    goalsWorkedOn: z.number().int().min(0).max(500).optional(),
    meetingsLogged: z.number().int().min(0).max(500).optional(),
    tasksCompleted: z.number().int().min(0).max(5000).optional(),
    tasksTotal: z.number().int().min(0).max(5000).optional(),
    productivityScore: z.number().int().min(0).max(100).optional(),
    notes: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(2000, 'Notes must not exceed 2000 characters').nullable().optional(),
    ),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateDailyProgressInput = z.infer<
  typeof updateDailyProgressSchema
>;

/**
 * Schema for listing DailyProgress snapshots with date-range filtering and pagination.
 */
export const queryDailyProgressSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  from: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
  to: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
  sortBy: z
    .enum([
      'id',
      'date',
      'goalsWorkedOn',
      'meetingsLogged',
      'tasksCompleted',
      'tasksTotal',
      'productivityScore',
      'createdAt',
      'updatedAt',
    ])
    .default('date'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type QueryDailyProgressInput = z.infer<typeof queryDailyProgressSchema>;

/**
 * Schema for logging/upserting a GoalCheckIn for `(goalId, date)`.
 */
export const upsertGoalCheckInSchema = z.strictObject({
  goalId: z.string().uuid('goalId must be a valid UUID'),
  date: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
  progressDelta: z.number().int().min(-100).max(100).default(0),
  note: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(1000, 'Note must not exceed 1000 characters').nullable().optional(),
  ),
});

export type UpsertGoalCheckInInput = z.infer<typeof upsertGoalCheckInSchema>;

/**
 * Schema for listing GoalCheckIn entries by goalId or date bounds.
 */
export const queryGoalCheckInSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  goalId: z.preprocess(
    emptyStringToUndefined,
    z.string().uuid('goalId must be a valid UUID').optional(),
  ),
  date: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
  from: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
  to: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
});

export type QueryGoalCheckInInput = z.infer<typeof queryGoalCheckInSchema>;

/**
 * Schema for the Reports & Analytics dashboard query (`today` | `week` | `month` activity).
 */
export const analyticsQuerySchema = z.object({
  activityPeriod: z.enum(['today', 'week', 'month']).default('today'),
  activityLimit: z.coerce.number().int().min(1).max(50).default(10),
});

export type AnalyticsQueryInput = z.infer<typeof analyticsQuerySchema>;

/**
 * Schema for weekly / monthly progress summary queries.
 */
export const progressSummaryQuerySchema = z.object({
  period: z.enum(['weekly', 'monthly']).default('weekly'),
  from: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
  to: z.preprocess(emptyStringToUndefined, isoDateString.optional()),
});

export type ProgressSummaryQueryInput = z.infer<
  typeof progressSummaryQuerySchema
>;

/**
 * Schema for the habit consistency heatmap (`days` window or calendar `year`).
 */
export const heatmapQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(366).default(90),
  year: z.preprocess(
    emptyStringToUndefined,
    z.coerce.number().int().min(2000).max(2100).optional(),
  ),
});

export type HeatmapQueryInput = z.infer<typeof heatmapQuerySchema>;

/**
 * Schema for the standalone Recent Activity feed endpoint.
 */
export const recentActivityQuerySchema = z.object({
  period: z.enum(['today', 'week', 'month']).default('today'),
  limit: z.coerce.number().int().min(1).max(50).default(15),
});

export type RecentActivityQueryInput = z.infer<
  typeof recentActivityQuerySchema
>;
