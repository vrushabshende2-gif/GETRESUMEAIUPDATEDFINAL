import { cookies } from "next/headers";
import { cache } from "react";

import { hashPassword, hashToken, randomOtp, randomToken, verifyPassword } from "@/lib/auth/security";
import { recordAuditEvent } from "@/lib/audit";
import { db } from "@/lib/db";
import { enqueueTask } from "@/lib/tasks/queue";

const sessionCookieName = "getresume_session";
const sessionLifetimeMs = 1000 * 60 * 60 * 24 * 14;
const otpLifetimeMs = 1000 * 60 * 10;

type UserRow = {
  id: string;
  email: string;
  full_name: string;
  password_hash: string;
  role: "candidate" | "recruiter" | "admin";
  is_discoverable: number;
  email_verified_at: string | null;
};

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: UserRow["role"];
  isDiscoverable: boolean;
};

function now() { return new Date().toISOString(); }
function future(milliseconds: number) { return new Date(Date.now() + milliseconds).toISOString(); }
function roleForRegistration(email: string, requestedRole: "candidate" | "recruiter" | undefined) {
  const adminEmails = (process.env.ADMIN_EMAILS || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  if (adminEmails.includes(email)) return "admin" as const;
  return requestedRole === "recruiter" ? "recruiter" as const : "candidate" as const;
}

function validateRegistration(fullName: string, email: string, confirmEmail: string, password: string) {
  if (fullName.trim().length < 2 || fullName.trim().length > 100) throw new Error("Enter a full name between 2 and 100 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (email !== confirmEmail.trim().toLowerCase()) throw new Error("The email addresses do not match. Check them before continuing.");
  validatePassword(password);
}

function validatePassword(password: string) {
  if (password.length < 12) throw new Error("Use a password with at least 12 characters.");
}

export async function registerUser(input: { fullName: string; email: string; confirmEmail: string; password: string; role?: "candidate" | "recruiter" }) {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const role = roleForRegistration(email, input.role);
  validateRegistration(fullName, email, input.confirmEmail, input.password);
  const existing = await db.get<{ id: string; email_verified_at: string | null }>("SELECT id, email_verified_at FROM users WHERE email = ?", [email]);
  if (existing?.email_verified_at) throw new Error("An account already exists for this email. Sign in instead.");
  if (!existing) {
    await db.run("INSERT INTO users (id, email, full_name, password_hash, role, is_discoverable, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)", [randomToken(16), email, fullName, await hashPassword(input.password), role, now()]);
  } else {
    await db.run("UPDATE users SET full_name = ?, password_hash = ?, role = ? WHERE id = ? AND email_verified_at IS NULL", [fullName, await hashPassword(input.password), role, existing.id]);
  }
  return issueOtp(email, "verify_email");
}

export async function issueOtp(email: string, purpose: "verify_email" | "reset_password") {
  const normalizedEmail = email.trim().toLowerCase();
  const code = randomOtp();
  const expiresAt = future(otpLifetimeMs);
  await db.run("DELETE FROM otp_challenges WHERE email = ? AND purpose = ?", [normalizedEmail, purpose]);
  await db.run("INSERT INTO otp_challenges (id, email, purpose, code_hash, attempts, expires_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)", [randomToken(16), normalizedEmail, purpose, hashToken(code), expiresAt, now()]);
  await enqueueTask({ kind: "cleanup_expired_auth", runAfter: future(otpLifetimeMs + 60_000), dedupeKey: "cleanup-expired-auth" });
  return { code, expiresAt };
}

export async function requestPasswordReset(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return null;
  const user = await db.get<{ id: string }>("SELECT id FROM users WHERE email = ? AND email_verified_at IS NOT NULL LIMIT 1", [normalizedEmail]);
  if (!user) return null;
  return issueOtp(normalizedEmail, "reset_password");
}

export async function requestVerificationCode(email: string, password: string) {
  const normalized = email.trim().toLowerCase();
  const user = await db.get<{ password_hash: string; email_verified_at: string | null }>("SELECT password_hash, email_verified_at FROM users WHERE email = ?", [normalized]);
  if (!user || user.email_verified_at || !(await verifyPassword(password, user.password_hash))) return null;
  return issueOtp(normalized, "verify_email");
}

export class EmailVerificationRequired extends Error {
  constructor() { super("Verify your email before signing in."); }
}

export async function resetPassword(email: string, code: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  validatePassword(password);
  const challenge = await db.get<{ id: string; code_hash: string; attempts: number; expires_at: string }>("SELECT id, code_hash, attempts, expires_at FROM otp_challenges WHERE email = ? AND purpose = 'reset_password' ORDER BY created_at DESC LIMIT 1", [normalizedEmail]);
  if (!challenge || new Date(challenge.expires_at).getTime() < Date.now()) throw new Error("This code has expired. Request a new password reset code.");
  if (challenge.attempts >= 5) throw new Error("Too many incorrect attempts. Request a new password reset code.");
  if (hashToken(code.trim()) !== challenge.code_hash) {
    await db.run("UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?", [challenge.id]);
    throw new Error("That password reset code is not correct.");
  }
  const user = await db.get<{ id: string }>("SELECT id FROM users WHERE email = ? AND email_verified_at IS NOT NULL LIMIT 1", [normalizedEmail]);
  if (!user) throw new Error("This account is not available for password reset.");
  const passwordHash = await hashPassword(password);
  await db.transaction(async (transaction) => {
    await transaction.run("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, user.id]);
    await transaction.run("DELETE FROM otp_challenges WHERE email = ? AND purpose = 'reset_password'", [normalizedEmail]);
    await transaction.run("DELETE FROM sessions WHERE user_id = ?", [user.id]);
    await recordAuditEvent({ action: "account.password_reset", resourceType: "user", resourceId: user.id, userId: user.id }, transaction);
  });
}

export async function verifyEmailOtp(email: string, code: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const challenge = await db.get<{ id: string; code_hash: string; attempts: number; expires_at: string }>("SELECT id, code_hash, attempts, expires_at FROM otp_challenges WHERE email = ? AND purpose = 'verify_email' ORDER BY created_at DESC LIMIT 1", [normalizedEmail]);
  if (!challenge || new Date(challenge.expires_at).getTime() < Date.now()) throw new Error("This code has expired. Request a new one.");
  if (challenge.attempts >= 5) throw new Error("Too many incorrect attempts. Request a new code.");
  if (hashToken(code.trim()) !== challenge.code_hash) {
    await db.run("UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?", [challenge.id]);
    throw new Error("That verification code is not correct.");
  }
  const user = await db.get<UserRow>("SELECT id, email, full_name, password_hash, role, is_discoverable, email_verified_at FROM users WHERE email = ?", [normalizedEmail]);
  if (!user) throw new Error("We could not find your account.");
  await db.transaction(async (transaction) => {
    await transaction.run("UPDATE users SET email_verified_at = ? WHERE id = ?", [now(), user.id]);
    await transaction.run("DELETE FROM otp_challenges WHERE email = ? AND purpose = 'verify_email'", [normalizedEmail]);
  });
  return createSession({ id: user.id, email: user.email, fullName: user.full_name, role: user.role, isDiscoverable: Boolean(user.is_discoverable) });
}

export async function authenticateUser(email: string, password: string) {
  const user = await db.get<UserRow>("SELECT id, email, full_name, password_hash, role, is_discoverable, email_verified_at FROM users WHERE email = ?", [email.trim().toLowerCase()]);
  if (!user || !(await verifyPassword(password, user.password_hash))) throw new Error("Email or password is incorrect.");
  if (!user.email_verified_at) throw new EmailVerificationRequired();
  return createSession({ id: user.id, email: user.email, fullName: user.full_name, role: user.role, isDiscoverable: Boolean(user.is_discoverable) });
}

export async function createSession(user: SessionUser) {
  const token = randomToken();
  const expiresAt = future(sessionLifetimeMs);
  const signedInAt = now();
  await db.run("INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)", [randomToken(16), user.id, hashToken(token), expiresAt, signedInAt]);
  await db.run("UPDATE users SET last_login_at = ? WHERE id = ?", [signedInAt, user.id]);
  await recordAuditEvent({ action: "account.signed_in", resourceType: "user", resourceId: user.id, userId: user.id });
  const cookieStore = await cookies();
  cookieStore.set(sessionCookieName, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: new Date(expiresAt) });
  return user;
}

export const currentSession = cache(async function currentSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(sessionCookieName)?.value;
  if (!token) return null;
  const result = await db.get<UserRow & { expires_at: string }>(["SELECT users.id, users.email, users.full_name, users.role, users.is_discoverable, sessions.expires_at", "FROM sessions JOIN users ON users.id = sessions.user_id", "WHERE sessions.token_hash = ? LIMIT 1"].join(" "), [hashToken(token)]);
  if (!result || new Date(result.expires_at).getTime() < Date.now()) {
    if (result) await db.run("DELETE FROM sessions WHERE token_hash = ?", [hashToken(token)]);
    return null;
  }
  return { id: result.id, email: result.email, fullName: result.full_name, role: result.role, isDiscoverable: Boolean(result.is_discoverable) } satisfies SessionUser;
});

export async function updateDiscoverability(user: SessionUser, isDiscoverable: boolean) {
  if (user.role !== "candidate") throw new Error("Only candidate profiles can appear in recruiter search.");
  await db.run("UPDATE users SET is_discoverable = ? WHERE id = ?", [isDiscoverable ? 1 : 0, user.id]);
  return isDiscoverable;
}

export async function destroySession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(sessionCookieName)?.value;
  if (token) await db.run("DELETE FROM sessions WHERE token_hash = ?", [hashToken(token)]);
  cookieStore.delete(sessionCookieName);
}
