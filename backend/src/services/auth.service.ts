import prisma from "../config/prisma";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "../lib/jwt-secret";
import { CIE_TESTS, summarizeStudent } from "../lib/risk";
import { randomInt } from "crypto";
import { httpError } from "../lib/http-error";
import { assertStrongPassword } from "../lib/login-guard";
import { currentOfferings, staffRole } from "./access.service";
import { getThresholds } from "./config.service";
import { clearAttempts, countAttempt } from "./login-lock.service";

export const SESSION_HOURS = 24;

interface TokenUser {
  id: string;
  role: string;
}

function signToken(user: TokenUser) {
  return jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: `${SESSION_HOURS}h` });
}

const COLLEGE_DOMAIN = "spa-ews.edu.in";
const UNUSED_HASH = bcrypt.hashSync(randomInt(2 ** 40).toString(), 10);

function assertActive(user: { role: string; deactivatedAt: Date | null; department: { active: boolean; name: string } }) {
  if (user.deactivatedAt) throw httpError(403, "This account is deactivated. Contact your department admin.");
  if (!user.department.active && user.role !== "SUPER_ADMIN") {
    throw httpError(403, `${user.department.name} is not in use at present. Contact the administrator.`);
  }
}

interface LoginInput {
  email: string; // or the part before the @, or a student's PRN
  password: string;
  role: string; // The role tab the user selected on the frontend
}

/**
 * Validates credentials and returns a signed JWT + user profile.
 */
export async function loginUser({ email, password, role }: LoginInput) {
  if (![email, password, role].every((v) => typeof v === "string")) throw httpError(400, "Invalid request data");

  // 1. Find the user by college email, by its first part, or by PRN, then verify the password
  const input = email.toLowerCase().trim();
  const user = await prisma.user.findFirst({
    where: input.includes("@")
      ? { email: input }
      : { OR: [{ email: `${input}@${COLLEGE_DOMAIN}` }, { studentProfile: { prnNumber: { equals: input, mode: "insensitive" } } }] },
    include: { department: { select: { active: true, name: true } } },
  });
  const key = user?.email ?? input; // one counter per account, whichever name was typed
  await countAttempt(key);
  // Unknown emails do the same work, so the response time does not reveal which emails exist
  const isValid = await bcrypt.compare(password, user?.passwordHash ?? UNUSED_HASH);
  if (!user || !isValid) throw httpError(401, "Invalid email or password");
  await clearAttempts(key);
  assertActive(user);

  // 2. Validate that the user's actual role matches the selected tab
  const roleMap: Record<string, string[]> = {
    student: ["STUDENT"],
    faculty: ["FACULTY"],
    admin: ["ADMIN", "SUPER_ADMIN"],
  };

  const allowedDbRoles = roleMap[role.toLowerCase()];
  if (!allowedDbRoles || !allowedDbRoles.includes(user.role)) {
    throw Object.assign(new Error("Invalid role for this account"), { statusCode: 401 });
  }

  // 3. Get full profile with deep relations
  const profile = await getUserById(user.id);

  return { token: signToken(user), profile };
}

/**
 * Retrieves the full user profile for a session restore (GET /api/auth/me).
 */
export async function getUserById(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      department: true,
      studentProfile: {
        include: {
          mentor: {
            include: { user: { select: { id: true, name: true, email: true } } },
          },
          courseEnrollments: {
            include: {
              cieAssessments: CIE_TESTS,
              offering: {
                include: {
                  course: true,
                  faculty: {
                    include: { user: { select: { id: true, name: true } } },
                  },
                },
              },
            },
          },
          academicHistory: true,
          externalAssessments: true,
        },
      },
      facultyProfile: {
        include: {
          courseOfferings: {
            include: { course: true },
          },
          classCoordinatorFor: true,
          mentoredStudents: {
            include: { user: { select: { id: true, name: true, email: true } } },
          },
        },
      },
    },
  });

  if (!user) {
    throw Object.assign(new Error("User not found"), { statusCode: 404 });
  }

  return buildProfile(user);
}

/**
 * Strips passwordHash and restructures the response for the frontend.
 */
async function buildProfile(user: any) {
  const { passwordHash, ...safeUser } = user;

  // Compute EWS status for students (current semester only)
  if (safeUser.studentProfile) {
    const summary = summarizeStudent(
      safeUser.studentProfile.courseEnrollments || [],
      safeUser.studentProfile.currentSemester,
      await getThresholds()
    );
    safeUser.studentProfile.avgAttendance = summary.attendance;
    safeUser.studentProfile.avgMarks = summary.marks;
    safeUser.studentProfile.ewsStatus = summary.status;
  }

  // The website shows only the pages this person can use
  const faculty = safeUser.facultyProfile;
  safeUser.access = {
    staffRole: staffRole(user),
    isMentor: !!faculty?.mentoredStudents.length,
    isCoordinator: !!faculty?.classCoordinatorFor.length,
    teaches: !!faculty && (await prisma.courseOffering.count({ where: await currentOfferings(user.id) })) > 0,
  };

  return safeUser;
}

/**
 * Changes a user's password.
 */
export async function changePasswordUser(userId: string, currentPass: string, newPass: string) {
  assertStrongPassword(newPass);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw Object.assign(new Error("User not found"), { statusCode: 404 });

  const key = `change:${userId}`;
  await countAttempt(key);
  const isValid = await bcrypt.compare(String(currentPass), user.passwordHash);
  if (!isValid) throw httpError(400, "Incorrect current password");
  await clearAttempts(key);

  const newHash = await bcrypt.hash(newPass, 10);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: newHash },
  });

  return { message: "Password updated successfully" };
}

// In-memory OTP store for simplicity. In production, use Redis.
// Key = email, Value = { otp, expiresAt }
const otpStore = new Map<string, { otp: string; expiresAt: number }>();

export async function requestAdminOtp(email: string) {
  // The code is only printed on the server until email sending is added, so it cannot work online
  if (process.env.NODE_ENV === "production") throw httpError(503, "Code login is not available yet. Use your password.");
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user || (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN")) {
    throw Object.assign(new Error("Invalid admin email"), { statusCode: 401 });
  }

  // Generate 6-digit OTP
  const otp = randomInt(100000, 1000000).toString();
  otpStore.set(user.email, {
    otp,
    expiresAt: Date.now() + 5 * 60 * 1000, // 5 mins
  });

  // Mocking email sending
  console.log(`\n\n=== ✉️ EMAIL SENT TO ${user.email} ===`);
  console.log(`Your Admin Login OTP is: ${otp}`);
  console.log(`Expires in 5 minutes.\n======================================\n`);

  return { message: "OTP sent to your email" };
}

export async function verifyAdminOtp(email: string, otpInput: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase().trim() },
    include: { department: { select: { active: true, name: true } } },
  });
  if (!user) throw Object.assign(new Error("Invalid request"), { statusCode: 400 });
  await countAttempt(user.email);

  const record = otpStore.get(user.email);
  if (!record) {
    throw Object.assign(new Error("OTP expired or not requested"), { statusCode: 400 });
  }

  if (Date.now() > record.expiresAt) {
    otpStore.delete(user.email);
    throw Object.assign(new Error("OTP expired"), { statusCode: 400 });
  }

  if (record.otp !== String(otpInput)) {
    throw Object.assign(new Error("Invalid OTP"), { statusCode: 400 });
  }

  otpStore.delete(user.email);
  await clearAttempts(user.email);
  assertActive(user);

  const profile = await getUserById(user.id);
  return { token: signToken(user), profile };
}
