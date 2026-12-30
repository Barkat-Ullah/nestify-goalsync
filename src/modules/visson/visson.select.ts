import type { Prisma } from '../../generated/prisma/client.js';

export const visionBoardSelect = {
  id: true,
  userId: true,
  title: true,
  description: true,
  imageUrl: true,
  imagePublicId: true,
  targetYear: true,
  targetDate: true,
  createdAt: true,
  updatedAt: true,
  // user: { select: { id: true } },
} satisfies Prisma.VisionBoardSelect;

export const visionMissionSelect = {
  id: true,
  userId: true,
  visionStatement: true,
  missionStatement: true,
  inspirationalQuote: true,
  createdAt: true,
  updatedAt: true,
  // user: { select: { id: true } },
} satisfies Prisma.VisionMissionSelect;
