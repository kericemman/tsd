import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { connectMongoDB } from "@/lib/mongodb";
import {
  hashPassword,
  newSessionToken,
  tokenDigest,
  verifyPassword,
} from "@/modules/newsroom/security";

export const premiumEmailSchema = z
  .email()
  .max(254)
  .transform((value) => value.trim().toLowerCase());
export type PremiumUser = {
  id: string;
  email: string;
  emailVerifiedAt: string;
  createdAt: string;
  updatedAt: string;
  fullName?: string;
  passwordHash?: string;
  googleSub?: string;
  termsAcceptedAt?: string;
};
type LoginToken = {
  tokenHash: string;
  email: string;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
};
type Session = { tokenHash: string; userId: string; expiresAt: Date; createdAt: Date };
type PendingRegistration = {
  tokenHash: string;
  email: string;
  fullName: string;
  passwordHash: string;
  termsAcceptedAt: string;
  returnTo: string;
  plan?: string;
  expiresAt: Date;
  createdAt: Date;
};
type PasswordReset = { tokenHash: string; userId: string; expiresAt: Date; createdAt: Date };
type OAuthState = {
  stateHash: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  plan?: string;
  registrationAcceptedAt?: string;
  expiresAt: Date;
  createdAt: Date;
};

async function collections() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  return {
    users: db.collection<PremiumUser>("premiumUsers"),
    tokens: db.collection<LoginToken>("premiumLoginTokens"),
    sessions: db.collection<Session>("premiumSessions"),
    registrations: db.collection<PendingRegistration>("premiumRegistrations"),
    resets: db.collection<PasswordReset>("premiumPasswordResets"),
    oauth: db.collection<OAuthState>("premiumOAuthStates"),
  };
}

let indexed: Promise<void> | undefined;
async function ensureIndexes() {
  if (!indexed)
    indexed = (async () => {
      const c = await collections();
      await Promise.all([
        c.users.createIndex({ email: 1 }, { unique: true }),
        c.tokens.createIndex({ tokenHash: 1 }, { unique: true }),
        c.tokens.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        c.sessions.createIndex({ tokenHash: 1 }, { unique: true }),
        c.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        c.registrations.createIndex({ tokenHash: 1 }, { unique: true }),
        c.registrations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        c.resets.createIndex({ tokenHash: 1 }, { unique: true }),
        c.resets.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        c.oauth.createIndex({ stateHash: 1 }, { unique: true }),
        c.oauth.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        c.users.createIndex({ googleSub: 1 }, { unique: true, sparse: true }),
      ]);
    })().catch((error: unknown) => {
      indexed = undefined;
      throw error;
    });
  return indexed;
}

export async function createRegistration(
  rawEmail: string,
  fullName: string,
  password: string,
  accepted: string,
  returnTo = "/premium/account",
  plan?: string,
) {
  const email = premiumEmailSchema.parse(rawEmail);
  await ensureIndexes();
  if (process.env.PUBLIC_ACCOUNTS_OPEN !== "true") return null;
  if (await premiumAccountExists(email)) return null;
  const token = newSessionToken();
  const now = new Date();
  await (
    await collections()
  ).registrations.insertOne({
    tokenHash: tokenDigest(token),
    email,
    fullName: fullName.trim(),
    passwordHash: await hashPassword(password),
    termsAcceptedAt: accepted,
    returnTo,
    plan,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 30 * 60_000),
  });
  return token;
}

export async function consumeRegistration(
  token: string,
): Promise<{ user: PremiumUser; sessionToken: string; returnTo: string; plan?: string } | null> {
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return null;
  await ensureIndexes();
  const c = await collections();
  const now = new Date();
  const record = await c.registrations.findOneAndDelete({
    tokenHash: tokenDigest(token),
    expiresAt: { $gt: now },
  });
  if (!record || (await c.users.findOne({ email: record.email }))) return null;
  const user: PremiumUser = {
    id: randomUUID(),
    email: record.email,
    fullName: record.fullName,
    passwordHash: record.passwordHash,
    termsAcceptedAt: record.termsAcceptedAt,
    emailVerifiedAt: now.toISOString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  try {
    await c.users.insertOne(user);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return null;
    throw error;
  }
  return { ...(await createPremiumSession(user)), returnTo: record.returnTo, plan: record.plan };
}

async function createPremiumSession(user: PremiumUser) {
  const now = new Date();
  const sessionToken = newSessionToken();
  await (
    await collections()
  ).sessions.insertOne({
    tokenHash: tokenDigest(sessionToken),
    userId: user.id,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
  });
  return { user, sessionToken };
}

const dummyPasswordHash = hashPassword("constant-auth-placeholder-password");

export async function signInWithPassword(rawEmail: string, password: string) {
  const email = premiumEmailSchema.parse(rawEmail);
  const c = await collections();
  const user = await c.users.findOne({ email });
  const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash));
  if (!user || !user.emailVerifiedAt || !valid) return null;
  return createPremiumSession(user);
}

export async function setPremiumPassword(
  userId: string,
  password: string,
  currentPassword?: string,
) {
  const c = await collections();
  const user = await c.users.findOne({ id: userId, emailVerifiedAt: { $exists: true } });
  if (!user) return false;
  if (
    user.passwordHash &&
    (!currentPassword || !(await verifyPassword(currentPassword, user.passwordHash)))
  )
    return false;
  await c.users.updateOne(
    { id: userId },
    { $set: { passwordHash: await hashPassword(password), updatedAt: new Date().toISOString() } },
  );
  return true;
}

export async function createPasswordReset(rawEmail: string) {
  const email = premiumEmailSchema.parse(rawEmail);
  await ensureIndexes();
  const c = await collections();
  const user = await c.users.findOne({ email, passwordHash: { $exists: true } });
  if (!user) return null;
  const token = newSessionToken();
  const now = new Date();
  await c.resets.insertOne({
    tokenHash: tokenDigest(token),
    userId: user.id,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 30 * 60_000),
  });
  return token;
}

export async function consumePasswordReset(token: string, password: string) {
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return false;
  await ensureIndexes();
  const c = await collections();
  const now = new Date();
  const reset = await c.resets.findOneAndDelete({
    tokenHash: tokenDigest(token),
    expiresAt: { $gt: now },
  });
  if (!reset) return false;
  await c.users.updateOne(
    { id: reset.userId },
    { $set: { passwordHash: await hashPassword(password), updatedAt: now.toISOString() } },
  );
  await c.sessions.deleteMany({ userId: reset.userId });
  return true;
}

export async function saveOAuthState(
  state: string,
  nonce: string,
  codeVerifier: string,
  returnTo: string,
  plan?: string,
  registrationAcceptedAt?: string,
) {
  await ensureIndexes();
  const now = new Date();
  await (
    await collections()
  ).oauth.insertOne({
    stateHash: tokenDigest(state),
    nonce,
    codeVerifier,
    returnTo,
    plan,
    registrationAcceptedAt,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 10 * 60_000),
  });
}

export async function consumeOAuthState(state: string) {
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(state)) return null;
  await ensureIndexes();
  return (await collections()).oauth.findOneAndDelete({
    stateHash: tokenDigest(state),
    expiresAt: { $gt: new Date() },
  });
}

export async function signInWithGoogle(
  googleSub: string,
  rawEmail: string,
  fullName: string,
  registrationAcceptedAt?: string,
) {
  await ensureIndexes();
  const email = premiumEmailSchema.parse(rawEmail);
  const c = await collections();
  const linked = await c.users.findOne({ googleSub });
  if (linked) return createPremiumSession(linked);
  if (await c.users.findOne({ email })) return null;
  if (process.env.PUBLIC_ACCOUNTS_OPEN !== "true" || !registrationAcceptedAt) return null;
  const now = new Date();
  const user: PremiumUser = {
    id: randomUUID(),
    email,
    fullName,
    googleSub,
    termsAcceptedAt: registrationAcceptedAt,
    emailVerifiedAt: now.toISOString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  try {
    await c.users.insertOne(user);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 11000) {
      const concurrentlyLinked = await c.users.findOne({ googleSub });
      return concurrentlyLinked ? createPremiumSession(concurrentlyLinked) : null;
    }
    throw error;
  }
  return createPremiumSession(user);
}

export async function createPremiumLoginToken(rawEmail: string): Promise<string> {
  const email = premiumEmailSchema.parse(rawEmail);
  await ensureIndexes();
  const token = newSessionToken();
  const now = new Date();
  await (
    await collections()
  ).tokens.insertOne({
    tokenHash: tokenDigest(token),
    email,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 15 * 60_000),
  });
  return token;
}

export async function premiumAccountExists(rawEmail: string): Promise<boolean> {
  const email = premiumEmailSchema.parse(rawEmail);
  const user = await (await collections()).users.findOne({ email }, { projection: { _id: 1 } });
  return Boolean(user);
}

export async function consumePremiumLoginToken(
  token: string,
): Promise<{ user: PremiumUser; sessionToken: string } | null> {
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return null;
  await ensureIndexes();
  const c = await collections();
  const now = new Date();
  const record = await c.tokens.findOneAndUpdate(
    { tokenHash: tokenDigest(token), expiresAt: { $gt: now }, consumedAt: { $exists: false } },
    { $set: { consumedAt: now } },
    { returnDocument: "after" },
  );
  if (!record) return null;
  const user = await c.users.findOne({ email: record.email, emailVerifiedAt: { $exists: true } });
  if (!user) return null;
  return createPremiumSession(user);
}

export async function premiumUserForSession(token?: string): Promise<PremiumUser | null> {
  if (!token || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) return null;
  const c = await collections();
  const session = await c.sessions.findOne({
    tokenHash: tokenDigest(token),
    expiresAt: { $gt: new Date() },
  });
  return session ? c.users.findOne({ id: session.userId }) : null;
}

export async function revokePremiumSession(token?: string): Promise<void> {
  if (!token) return;
  await (await collections()).sessions.deleteOne({ tokenHash: tokenDigest(token) });
}
