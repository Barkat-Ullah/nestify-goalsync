import { z } from 'zod';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const idParamSchema = z.string().uuid('Parameter id must be a valid UUID');

export const createGlobalAffirmationSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1, 'Text is required')
    .max(2000, 'Text must not exceed 2000 characters'),
});

export type CreateGlobalAffirmationInput = z.infer<typeof createGlobalAffirmationSchema>;

export const updateGlobalAffirmationSchema = z
  .strictObject({
    text: z
      .string()
      .trim()
      .min(1, 'Text cannot be empty')
      .max(2000, 'Text must not exceed 2000 characters')
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateGlobalAffirmationInput = z.infer<typeof updateGlobalAffirmationSchema>;

export const queryGlobalAffirmationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  searchTerm: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().min(1).max(120).optional(),
  ),
  sortBy: z
    .enum(['id', 'text', 'userId', 'createdAt', 'updatedAt'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  createdAt: z.preprocess(
    emptyStringToUndefined,
    z
      .string()
      .regex(
        /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/,
        'createdAt must be in YYYY-MM or YYYY-MM-DD format',
      )
      .optional(),
  ),
});

export type QueryGlobalAffirmationInput = z.infer<typeof queryGlobalAffirmationSchema>;
