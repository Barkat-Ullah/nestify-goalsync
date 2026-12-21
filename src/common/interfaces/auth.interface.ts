import type { Request } from 'express';
import type { Role } from '../../generated/prisma/client.js';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  sessionId?: string;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}
