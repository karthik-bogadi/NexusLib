import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type {
  CirculationPolicyDto,
  LoginUserInput,
  PublicUser,
  RegisterUserInput,
} from "../types/auth.js";
import { AppError } from "../utils/errors.js";
import { signAuthToken } from "../utils/jwt.js";
import { analyticsService } from "./analyticsService.js";

const BCRYPT_ROUNDS = 12;

const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  memberId: true,
  department: true,
  designation: true,
  researchInterests: true,
  isActive: true,
  createdAt: true,
} as const;

export class AuthService {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  async register(input: RegisterUserInput): Promise<{
    user: PublicUser;
    token: string;
  }> {
    if (input.role === "ADMIN") {
      throw new AppError(
        403,
        "ADMIN_REGISTRATION_FORBIDDEN",
        "Administrator accounts cannot be created via public registration."
      );
    }

    const existingEmail = await this.db.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existingEmail) {
      throw new AppError(
        409,
        "EMAIL_ALREADY_EXISTS",
        "An account with this email address already exists."
      );
    }

    if (input.memberId) {
      const existingMember = await this.db.user.findUnique({
        where: { memberId: input.memberId },
        select: { id: true },
      });
      if (existingMember) {
        throw new AppError(
          409,
          "MEMBER_ID_ALREADY_EXISTS",
          "This student/faculty ID is already registered."
        );
      }
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

    const user = await this.db.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        role: input.role,
        memberId: input.memberId ?? null,
        department: input.department ?? null,
        ...(input.designation !== undefined ? { designation: input.designation ?? null } : {}),
        ...(input.researchInterests && input.researchInterests.length > 0
          ? { researchInterests: input.researchInterests }
          : {}),
      },
      select: USER_PUBLIC_SELECT,
    });

    const token = signAuthToken({
      sub: user.id,
      role: user.role,
      email: user.email,
    });

    analyticsService.invalidateCache();
    return { user, token };
  }

  async login(input: LoginUserInput): Promise<{
    user: PublicUser;
    token: string;
  }> {
    const record = await this.db.user.findUnique({
      where: { email: input.email },
    });

    if (!record) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password."
      );
    }

    const passwordValid = await bcrypt.compare(input.password, record.passwordHash);
    if (!passwordValid) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password."
      );
    }

    if (!record.isActive) {
      throw new AppError(
        403,
        "ACCOUNT_DISABLED",
        "Your account has been disabled. Please contact a librarian."
      );
    }

    const user: PublicUser = {
      id: record.id,
      name: record.name,
      email: record.email,
      role: record.role,
      memberId: record.memberId,
      department: record.department,
      designation: (record as { designation?: string | null }).designation ?? null,
      researchInterests:
        (record as { researchInterests?: string[] }).researchInterests ?? [],
      isActive: record.isActive,
      createdAt: record.createdAt,
    };

    const token = signAuthToken({
      sub: user.id,
      role: user.role,
      email: user.email,
    });

    analyticsService.invalidateCache();
    return { user, token };
  }

  async getProfile(userId: string): Promise<{
    user: PublicUser;
    policy: CirculationPolicyDto;
    activeLoansCount: number;
  }> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: USER_PUBLIC_SELECT,
    });
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "User account not found.");
    }

    const [policyRow, activeLoansCount] = await Promise.all([
      this.db.circulationPolicy.findUnique({ where: { role: user.role } }),
      this.db.borrowTransaction.count({
        where: {
          borrowerId: user.id,
          returnedAt: null,
        },
      }),
    ]);

    const policy: CirculationPolicyDto = policyRow
      ? {
          role: policyRow.role,
          loanDurationDays: policyRow.loanDurationDays,
          maxActiveLoans: policyRow.maxActiveLoans,
        }
      : {
          role: user.role,
          loanDurationDays: 14,
          maxActiveLoans: null,
        };

    return { user, policy, activeLoansCount };
  }

  async updateFacultyResearchInterests(
    userId: string,
    input: { researchInterests: string[]; designation?: string | null }
  ): Promise<PublicUser> {
    const existing = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!existing) {
      throw new AppError(404, "USER_NOT_FOUND", "User account not found.");
    }
    if (existing.role !== "FACULTY") {
      throw new AppError(
        403,
        "FACULTY_ONLY",
        "Only Faculty members can manage faculty research areas & interests."
      );
    }

    const updated = await this.db.user.update({
      where: { id: userId },
      data: {
        researchInterests: input.researchInterests,
        ...(input.designation !== undefined ? { designation: input.designation } : {}),
      },
      select: USER_PUBLIC_SELECT,
    });

    analyticsService.invalidateCache();
    return updated;
  }
}

export const authService = new AuthService();
