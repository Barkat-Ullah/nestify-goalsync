import { z } from 'zod';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const idParamSchema = z.string().uuid('Parameter id must be a valid UUID');

export const createTestSchema = z.strictObject({
  name: z.string().trim().min(1),
  email: z.string().trim().min(1),
  age: z.number().int(),
  address: z.string().trim().nullable().optional(),
});

export type CreateTestInput = z.infer<typeof createTestSchema>;

export const updateTestSchema = z
  .strictObject({
    name: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    age: z.number().int().optional(),
    address: z.string().trim().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateTestInput = z.infer<typeof updateTestSchema>;

export const queryTestSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  searchTerm: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().min(1).max(120).optional(),
  ),
  sortBy: z
    .enum(['id', 'name', 'email', 'age', 'address'])
    .default('id'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type QueryTestInput = z.infer<typeof queryTestSchema>;
