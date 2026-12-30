import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import {
  ApprovalStatus,
  Role,
  UserStatus,
  type Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SAFE_AUTH_USER_SELECT } from '../auth/auth.service.js';
import type {
  ListUnapprovedUsersQueryInput,
  ListUsersQueryInput,
  UpdateMyProfileInput,
  UpdateProfileImgInput,
  UpdateUserApprovalInput,
  UpdateUserByAdminInput,
  UpdateUserStatusInput,
} from './dto/user.schema.js';

const USER_PROFILE_DETAIL_SELECT = {
  ...SAFE_AUTH_USER_SELECT,
  subscription: {
    select: {
      id: true,
      status: true,
      currentPeriodStart: true,
      currentPeriodEnd: true,
      cancelAtPeriodEnd: true,
      plan: {
        select: {
          id: true,
          name: true,
          tier: true,
          priceCents: true,
          currency: true,
          interval: true,
        },
      },
    },
  },
  _count: {
    select: {
      goals: true,
      clients: true,
      followers: true,
      following: true,
    },
  },
} as const;

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async getAllUsersFromDB(query: ListUsersQueryInput) {
    const { page, limit, search, status, approvalStatus, role } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(status ? { status } : {}),
      ...(approvalStatus ? { approvalStatus } : {}),
      ...(role ? { role } : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { city: { contains: search, mode: 'insensitive' } },
              { profession: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: SAFE_AUTH_USER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return createPaginatedResult(users, page, limit, total);
  }

  async getMyProfileFromDB(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: USER_PROFILE_DETAIL_SELECT,
    });

    if (!user) {
      throw new NotFoundException('Profile not found');
    }

    return user;
  }

  async getUserDetailsFromDB(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: USER_PROFILE_DETAIL_SELECT,
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async updateMyProfileIntoDB(userId: string, payload: UpdateMyProfileInput) {
    await this.ensureActiveUserExists(userId);

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(payload.fullName !== undefined
          ? { fullName: payload.fullName }
          : {}),
        ...(payload.bio !== undefined ? { bio: payload.bio } : {}),
        ...(payload.industry !== undefined
          ? { industry: payload.industry }
          : {}),
        ...(payload.businessType !== undefined
          ? { businessType: payload.businessType }
          : {}),
        ...(payload.profession !== undefined
          ? { profession: payload.profession }
          : {}),
        ...(payload.city !== undefined ? { city: payload.city } : {}),
        ...(payload.fullAddress !== undefined
          ? { fullAddress: payload.fullAddress }
          : {}),
        ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
        ...(payload.onboardingCompleted !== undefined
          ? { onboardingCompleted: payload.onboardingCompleted }
          : {}),
        ...(payload.fcmToken !== undefined
          ? { fcmToken: payload.fcmToken }
          : {}),
      },
      select: USER_PROFILE_DETAIL_SELECT,
    });
  }

  async getAllUnApproveUser(query: ListUnapprovedUsersQueryInput) {
    const { page, limit, search } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      role: Role.USER,
      approvalStatus: ApprovalStatus.PENDING,
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { businessType: { contains: search, mode: 'insensitive' } },
              { city: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: SAFE_AUTH_USER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return createPaginatedResult(users, page, limit, total);
  }

  async updateUserStatus(
    targetUserId: string,
    payload: UpdateUserStatusInput,
    actingAdminId: string,
  ) {
    if (
      targetUserId === actingAdminId &&
      payload.status !== UserStatus.ACTIVE
    ) {
      throw new ForbiddenException('Administrators cannot suspend themselves');
    }

    await this.ensureActiveUserExists(targetUserId);

    const shouldRevokeSessions =
      payload.status === UserStatus.SUSPENDED ||
      payload.status === UserStatus.BLOCKED;

    if (shouldRevokeSessions) {
      const [updatedUser] = await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id: targetUserId },
          data: { status: payload.status, isOnline: false },
          select: SAFE_AUTH_USER_SELECT,
        }),
        this.prisma.userSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);

      return updatedUser;
    }

    return this.prisma.user.update({
      where: { id: targetUserId },
      data: { status: payload.status },
      select: SAFE_AUTH_USER_SELECT,
    });
  }

  async updateUserApproval(
    targetUserId: string,
    payload: UpdateUserApprovalInput,
    actingAdminId: string,
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null },
      select: { id: true, trialStartsAt: true, trialEndsAt: true },
    });

    if (!existing) {
      throw new NotFoundException('User not found');
    }

    const isApproved = payload.approvalStatus === ApprovalStatus.APPROVED;
    const now = new Date();
    const shouldStartTrial = isApproved && !existing.trialStartsAt;
    const trialEndsAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    return this.prisma.user.update({
      where: { id: targetUserId },
      data: {
        approvalStatus: payload.approvalStatus,
        isApproved,
        approvedAt: isApproved ? now : null,
        approvedById: isApproved ? actingAdminId : null,
        ...(shouldStartTrial ? { trialStartsAt: now, trialEndsAt } : {}),
      },
      select: SAFE_AUTH_USER_SELECT,
    });
  }

  async softDeleteUserIntoDB(targetUserId: string, actingAdminId: string) {
    if (targetUserId === actingAdminId) {
      throw new ForbiddenException('Administrators cannot delete themselves');
    }

    await this.ensureActiveUserExists(targetUserId);

    const now = new Date();

    const [deletedUser] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: targetUserId },
        data: {
          deletedAt: now,
          status: UserStatus.INACTIVE,
          isOnline: false,
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          deletedAt: true,
        },
      }),
      this.prisma.userSession.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    return {
      message: 'User soft-deleted successfully',
      user: deletedUser,
    };
  }

  async hardDeleteUserIntoDB(targetUserId: string, actingAdminId: string) {
    if (targetUserId === actingAdminId) {
      throw new ForbiddenException('Administrators cannot delete themselves');
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, email: true, fullName: true },
    });

    if (!existing) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.user.delete({
      where: { id: targetUserId },
    });

    return {
      message: 'User permanently deleted',
      deletedUser: existing,
    };
  }

  async updateUserIntoDb(
    targetUserId: string,
    payload: UpdateUserByAdminInput,
    actingAdminId: string,
  ) {
    const existing = await this.prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null },
      select: { id: true, trialStartsAt: true },
    });

    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (payload.email) {
      const emailOwner = await this.prisma.user.findFirst({
        where: {
          email: payload.email,
          id: { not: targetUserId },
        },
        select: { id: true },
      });

      if (emailOwner) {
        throw new ConflictException(
          'Another account is already using this email address',
        );
      }
    }

    const now = new Date();
    const isApproving = payload.approvalStatus === ApprovalStatus.APPROVED;
    const shouldStartTrial = isApproving && !existing.trialStartsAt;
    const trialEndsAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    const approvalPatch =
      payload.approvalStatus !== undefined
        ? {
            approvalStatus: payload.approvalStatus,
            isApproved: isApproving,
            approvedAt: isApproving ? now : null,
            approvedById: isApproving ? actingAdminId : null,
            ...(shouldStartTrial ? { trialStartsAt: now, trialEndsAt } : {}),
          }
        : {};

    return this.prisma.user.update({
      where: { id: targetUserId },
      data: {
        ...(payload.fullName !== undefined
          ? { fullName: payload.fullName }
          : {}),
        ...(payload.email !== undefined ? { email: payload.email } : {}),
        ...(payload.bio !== undefined ? { bio: payload.bio } : {}),
        ...(payload.industry !== undefined
          ? { industry: payload.industry }
          : {}),
        ...(payload.businessType !== undefined
          ? { businessType: payload.businessType }
          : {}),
        ...(payload.profession !== undefined
          ? { profession: payload.profession }
          : {}),
        ...(payload.city !== undefined ? { city: payload.city } : {}),
        ...(payload.fullAddress !== undefined
          ? { fullAddress: payload.fullAddress }
          : {}),
        ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
        ...(payload.role !== undefined ? { role: payload.role } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(payload.onboardingCompleted !== undefined
          ? { onboardingCompleted: payload.onboardingCompleted }
          : {}),
        ...approvalPatch,
      },
      select: SAFE_AUTH_USER_SELECT,
    });
  }

  async updateProfileImg(userId: string, payload: UpdateProfileImgInput) {
    await this.ensureActiveUserExists(userId);

    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(payload.avatarUrl !== undefined
          ? { avatarUrl: payload.avatarUrl }
          : {}),
        ...(payload.coverImageUrl !== undefined
          ? { coverImageUrl: payload.coverImageUrl }
          : {}),
      },
      select: SAFE_AUTH_USER_SELECT,
    });
  }

  private async ensureActiveUserExists(userId: string): Promise<void> {
    const exists = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true },
    });

    if (!exists) {
      throw new NotFoundException('User not found');
    }
  }
}
