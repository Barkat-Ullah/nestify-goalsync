import type { Prisma } from '../../generated/prisma/client.js';

// Customize selected fields or uncomment relations as needed
export const testSelect = {
  id: true,
  name: true,
  email: true,
  age: true,
  address: true,
} satisfies Prisma.TestSelect;
