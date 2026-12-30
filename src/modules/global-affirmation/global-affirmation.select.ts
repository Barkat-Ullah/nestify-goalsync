import type { Prisma } from '../../generated/prisma/client.js';

// Customize selected fields or uncomment relations as needed
export const globalAffirmationSelect = {
  id: true,
  text: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
  // user: { select: { id: true } },
} satisfies Prisma.GlobalAffirmationSelect;
