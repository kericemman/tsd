import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { connectMongoDB } from "@/lib/mongodb";
import type { EmailPreferences, SignupInput } from "@/modules/email/preferences";
import { tokenDigest } from "@/modules/newsroom/security";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
export type EmailSubscriber = {
  id: string;
  email: string;
  status: "pending" | "active" | "unsubscribed" | "suppressed";
  frequency: "weekly" | "daily" | "off";
  name?: string;
  preferences?: EmailPreferences;
  /** Choices an active subscriber sent from a signup form, used only after opening their own link. */
  requestedPreferences?: EmailPreferences;
  consentAt: string;
  confirmedAt?: string;
  unsubscribedAt?: string;
  suppressionReason?: string;
  verificationTokenHash?: string;
  verificationExpiresAt?: Date;
  /** Set while a confirmation email still has to go out. */
  confirmationDueAt?: string;
  confirmationAttempts?: number;
  updatedAt: string;
};
type EmailDelivery = {
  id: string;
  subscriberId: string;
  providerMessageId?: string;
  kind: "confirmation" | "welcome" | "newsletter" | "preferences";
  status: "queued" | "sent" | "delivered" | "bounced" | "complained" | "failed";
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
};

async function collections() {
  await connectMongoDB();
  const database = mongoose.connection.db;
  if (!database) throw new Error("MongoDB unavailable");
  return {
    subscribers: database.collection<EmailSubscriber>("emailSubscribers"),
    deliveries: database.collection<EmailDelivery>("emailDeliveries"),
    webhooks: database.collection<{ id: string; eventId: string; at: string }>(
      "emailWebhookEvents",
    ),
  };
}

let indexesPromise: Promise<void> | undefined;
export function ensureEmailIndexes(): Promise<void> {
  if (!indexesPromise)
    indexesPromise = (async () => {
      const c = await collections();
      await Promise.all([
        c.subscribers.createIndex({ email: 1 }, { unique: true }),
        c.subscribers.createIndex({ verificationTokenHash: 1 }, { sparse: true }),
        c.subscribers.createIndex({ status: 1, frequency: 1 }),
        c.subscribers.createIndex({ confirmationDueAt: 1 }, { sparse: true }),
        c.deliveries.createIndex({ idempotencyKey: 1 }, { unique: true }),
        c.deliveries.createIndex({ providerMessageId: 1 }, { sparse: true }),
        c.webhooks.createIndex({ eventId: 1 }, { unique: true }),
      ]);
    })().catch((error: unknown) => {
      indexesPromise = undefined;
      throw error;
    });
  return indexesPromise;
}

const confirmationLink = () => {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    fields: {
      verificationTokenHash: tokenDigest(token),
      verificationExpiresAt: new Date(Date.now() + 24 * 60 * 60_000),
    },
  };
};

/**
 * Saves a signup as unconfirmed. Someone who already subscribes keeps their settings, because
 * anyone can type their address; they get a private link to change them instead. The worker sends
 * the email from `dueAt` on, unless confirmationSent was called first.
 */
export async function requestEmailSubscription(
  rawEmail: string,
  details?: Pick<SignupInput, "name" | "topics" | "regions" | "delivery">,
  dueAt = new Date(),
): Promise<{ token?: string; subscriberId?: string; existing?: true }> {
  await ensureEmailIndexes();
  const email = emailSchema.parse(rawEmail);
  const c = await collections();
  const existing = await c.subscribers.findOne({ email });
  if (existing?.status === "suppressed") return {};
  const preferences = details && {
    topics: details.topics,
    regions: details.regions,
    delivery: details.delivery,
  };
  if (existing?.status === "active") {
    if (!preferences) return {};
    await c.subscribers.updateOne(
      { id: existing.id, status: "active" },
      {
        $set: {
          requestedPreferences: preferences,
          confirmationDueAt: dueAt.toISOString(),
          confirmationAttempts: 0,
        },
      },
    );
    return { subscriberId: existing.id, existing: true };
  }
  const { token, fields } = confirmationLink();
  const now = new Date().toISOString();
  const id = existing?.id ?? randomUUID();
  await c.subscribers.updateOne(
    { email },
    {
      $set: {
        id,
        email,
        ...(details && { name: details.name, preferences }),
        status: "pending",
        frequency: "daily",
        consentAt: now,
        updatedAt: now,
        ...fields,
        confirmationDueAt: dueAt.toISOString(),
        confirmationAttempts: 0,
      },
    },
    { upsert: true },
  );
  return { token, subscriberId: id };
}

const maxConfirmationAttempts = 30;

/** Takes the next signup whose email is due. Retries wait longer each time. */
export async function claimConfirmation(
  now: Date,
): Promise<{ id: string; email: string; token?: string } | null> {
  const c = await collections();
  const next = await c.subscribers.findOne(
    {
      status: { $in: ["pending", "active"] },
      confirmationDueAt: { $lte: now.toISOString() },
      confirmationAttempts: { $lt: maxConfirmationAttempts },
    },
    { sort: { confirmationDueAt: 1 } },
  );
  if (!next) return null;
  const attempts = next.confirmationAttempts ?? 0;
  const link = next.status === "pending" ? confirmationLink() : undefined;
  const claimed = await c.subscribers.updateOne(
    { id: next.id, status: next.status, confirmationDueAt: next.confirmationDueAt },
    {
      $set: {
        ...link?.fields,
        confirmationAttempts: attempts + 1,
        confirmationDueAt: new Date(
          now.getTime() + Math.min(24, 2 ** attempts) * 60 * 60_000,
        ).toISOString(),
      },
    },
  );
  return claimed.modifiedCount ? { id: next.id, email: next.email, token: link?.token } : null;
}

export async function confirmationSent(id: string): Promise<void> {
  await (
    await collections()
  ).subscribers.updateOne({ id }, { $unset: { confirmationDueAt: "", confirmationAttempts: "" } });
}

/** Signups saved while no confirmation email could be sent. */
export async function countWaitingSignups(): Promise<number> {
  return (await collections()).subscribers.countDocuments({
    status: "pending",
    confirmationDueAt: { $exists: true },
  });
}

export async function confirmEmailSubscription(token: string): Promise<EmailSubscriber | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const c = await collections();
  const now = new Date().toISOString();
  return c.subscribers.findOneAndUpdate(
    {
      verificationTokenHash: tokenDigest(token),
      verificationExpiresAt: { $gt: new Date() },
      status: "pending",
    },
    {
      $set: { status: "active", confirmedAt: now, updatedAt: now },
      $unset: {
        verificationTokenHash: "",
        verificationExpiresAt: "",
        confirmationDueAt: "",
        confirmationAttempts: "",
      },
    },
    { returnDocument: "after" },
  );
}

type LinkPurpose = "unsubscribe" | "preferences";
function linkMac(purpose: LinkPurpose, id: string): Buffer {
  const secret = process.env.EMAIL_TOKEN_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("EMAIL_TOKEN_SECRET must be configured with at least 32 characters");
  return createHmac("sha256", secret).update(`${purpose}:${id}`).digest();
}

const linkToken = (purpose: LinkPurpose, id: string) =>
  `${id}.${linkMac(purpose, id).toString("base64url")}`;
/** Signed links for one subscriber. A link for one purpose does not work for the other. */
export const unsubscribeToken = (id: string) => linkToken("unsubscribe", id);
export const preferencesToken = (id: string) => linkToken("preferences", id);

function linkId(purpose: LinkPurpose, token: string): string | null {
  const [id, digest] = token.split(".");
  if (!z.uuid().safeParse(id).success || !digest) return null;
  const supplied = Buffer.from(digest, "base64url");
  const expected = linkMac(purpose, id);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected) ? id : null;
}

export const unsubscribeId = (token: string) => linkId("unsubscribe", token);

/** The active subscriber a private preferences link belongs to. */
export async function subscriberForPreferences(token: string): Promise<EmailSubscriber | null> {
  const id = linkId("preferences", token);
  return id ? (await collections()).subscribers.findOne({ id, status: "active" }) : null;
}

export async function savePreferences(
  token: string,
  preferences: EmailPreferences,
): Promise<boolean> {
  const id = linkId("preferences", token);
  if (!id) return false;
  const c = await collections();
  const result = await c.subscribers.updateOne(
    { id, status: "active" },
    {
      $set: { preferences, updatedAt: new Date().toISOString() },
      $unset: { requestedPreferences: "", confirmationDueAt: "", confirmationAttempts: "" },
    },
  );
  return result.matchedCount === 1;
}

export async function unsubscribeEmail(token: string): Promise<boolean> {
  const id = unsubscribeId(token);
  if (!id) return false;
  const c = await collections();
  const result = await c.subscribers.updateOne(
    { id, status: { $in: ["active", "pending"] } },
    {
      $set: {
        status: "unsubscribed",
        frequency: "off",
        unsubscribedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    },
  );
  return result.modifiedCount > 0;
}

export async function deliveryStarted(
  subscriberId: string,
  kind: EmailDelivery["kind"],
  idempotencyKey: string,
): Promise<void> {
  const c = await collections();
  const now = new Date().toISOString();
  await c.deliveries.updateOne(
    { idempotencyKey },
    {
      $setOnInsert: {
        id: randomUUID(),
        subscriberId,
        kind,
        status: "queued",
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  );
}

export async function deliveryFinished(
  idempotencyKey: string,
  providerMessageId?: string,
  error?: string,
): Promise<void> {
  const c = await collections();
  await c.deliveries.updateOne(
    { idempotencyKey },
    {
      $set: {
        status: error ? "failed" : "sent",
        providerMessageId,
        error,
        updatedAt: new Date().toISOString(),
      },
    },
  );
}

export async function recordEmailEvent(
  eventId: string,
  type: string,
  providerMessageId: string,
  recipient: string,
): Promise<void> {
  const c = await collections();
  // Apply idempotent state changes before marking the event handled. A failed
  // write can then be retried by the provider.
  if (await c.webhooks.findOne({ eventId })) return;
  const status =
    type === "email.delivered"
      ? "delivered"
      : type === "email.bounced"
        ? "bounced"
        : type === "email.complained"
          ? "complained"
          : type === "email.failed"
            ? "failed"
            : null;
  if (status)
    await c.deliveries.updateOne(
      { providerMessageId },
      { $set: { status, updatedAt: new Date().toISOString() } },
    );
  if (status === "bounced" || status === "complained")
    await c.subscribers.updateOne(
      { email: recipient.toLowerCase() },
      {
        $set: {
          status: "suppressed",
          frequency: "off",
          suppressionReason: status,
          updatedAt: new Date().toISOString(),
        },
      },
    );
  await c.webhooks.updateOne(
    { eventId },
    { $setOnInsert: { id: randomUUID(), eventId, at: new Date().toISOString() } },
    { upsert: true },
  );
}

export async function listActiveSubscribers(limit = 1000): Promise<EmailSubscriber[]> {
  return (await collections()).subscribers
    .find({ status: "active", frequency: { $ne: "off" } })
    .limit(Math.min(limit, 5000))
    .toArray();
}

export async function emailForSubscriber(id: string): Promise<string | null> {
  return (await collections()).subscribers.findOne({ id }).then((record) => record?.email ?? null);
}

export async function getDelivery(
  idempotencyKey: string,
): Promise<Pick<EmailDelivery, "status"> | null> {
  return (await collections()).deliveries.findOne({ idempotencyKey });
}

/** Confirmed subscribers as of a moment, so an email goes to the list the owner approved it for. */
export async function newsletterRecipients(
  confirmedBefore: string,
): Promise<AsyncIterable<Pick<EmailSubscriber, "id" | "email" | "preferences">>> {
  return (await collections()).subscribers
    .find({
      status: "active",
      frequency: { $ne: "off" },
      confirmedAt: { $lte: confirmedBefore },
    })
    .sort({ id: 1 });
}

export async function isActiveSubscriber(id: string): Promise<boolean> {
  return Boolean(
    await (
      await collections()
    ).subscribers.findOne({ id, status: "active", frequency: { $ne: "off" } }),
  );
}

export async function countActiveSubscribers(): Promise<number> {
  return (await collections()).subscribers.countDocuments({
    status: "active",
    frequency: { $ne: "off" },
  });
}
