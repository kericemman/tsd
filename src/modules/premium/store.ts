import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import {
  configuredPremiumPlans,
  premiumOnboardingSchema,
  type PremiumOnboarding,
} from "./contracts";
import { periodEnd } from "./entitlement";
import { canReceivePremiumWhatsApp } from "./entitlement";
import { initializePaystackTransaction, type VerifiedPaystackTransaction } from "./paystack";
import { appUrl } from "@/lib/public-urls";

type PremiumCustomer = PremiumOnboarding & {
  updatedAt: string;
  whatsappConsentAt?: string;
  emailConsentAt?: string;
  whatsappPaused?: boolean;
  verifiedPhoneE164?: string;
  phoneVerifiedAt?: string;
};
type PaymentAttempt = {
  id: string;
  reference: string;
  userId: string;
  planId: string;
  amountMinor: number;
  currency: "KES";
  billingPeriod: "monthly" | "quarterly" | "annual";
  status: "pending" | "paid" | "failed";
  createdAt: string;
  updatedAt: string;
  providerTransactionId?: number;
};
type PremiumSubscription = {
  userId: string;
  planId: string;
  status: "active" | "grace" | "cancel_at_period_end" | "canceled" | "expired";
  currentPeriodStart: string;
  currentPeriodEnd: string;
  updatedAt: string;
  lastPaymentReference: string;
};
type PaymentLedgerEntry = {
  reference: string;
  userId: string;
  amountMinor: number;
  currency: "KES";
  providerTransactionId?: number;
  paidAt: string;
  recordedAt: string;
};

async function collections() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  return {
    customers: db.collection<PremiumCustomer>("premiumCustomers"),
    attempts: db.collection<PaymentAttempt>("premiumPaymentAttempts"),
    subscriptions: db.collection<PremiumSubscription>("premiumSubscriptions"),
    ledger: db.collection<PaymentLedgerEntry>("premiumPaymentLedger"),
  };
}

let indexed: Promise<void> | undefined;
function ensureIndexes() {
  if (!indexed)
    indexed = (async () => {
      const c = await collections();
      await Promise.all([
        c.customers.createIndex({ userId: 1 }, { unique: true }),
        c.attempts.createIndex({ reference: 1 }, { unique: true }),
        c.attempts.createIndex({ status: 1, updatedAt: 1 }),
        c.subscriptions.createIndex({ userId: 1 }, { unique: true }),
        c.ledger.createIndex({ reference: 1 }, { unique: true }),
      ]);
    })().catch((error: unknown) => {
      indexed = undefined;
      throw error;
    });
  return indexed;
}

export async function premiumAccountSnapshot(userId: string) {
  const c = await collections();
  const [profile, subscription] = await Promise.all([
    c.customers.findOne({ userId }),
    c.subscriptions.findOne({ userId }),
  ]);
  return { profile, subscription };
}

export async function savePremiumOnboarding(
  userId: string,
  email: string,
  input: Omit<PremiumOnboarding, "userId" | "email">,
): Promise<void> {
  const parsed = premiumOnboardingSchema.parse({ ...input, userId, email });
  await ensureIndexes();
  const c = await collections();
  const now = new Date().toISOString();
  const existing = await c.customers.findOne({ userId });
  await c.customers.updateOne(
    { userId: parsed.userId },
    {
      $set: {
        ...parsed,
        updatedAt: now,
        whatsappPaused: parsed.whatsappConsent
          ? existing?.whatsappConsent
            ? Boolean(existing.whatsappPaused)
            : false
          : true,
        whatsappConsentAt: parsed.whatsappConsent
          ? (existing?.whatsappConsentAt ?? now)
          : undefined,
        emailConsentAt: parsed.emailConsent ? (existing?.emailConsentAt ?? now) : undefined,
      },
      ...(existing?.phoneE164 && existing.phoneE164 !== parsed.phoneE164
        ? { $unset: { verifiedPhoneE164: "", phoneVerifiedAt: "" } }
        : {}),
    },
    { upsert: true },
  );
}

export async function preparePremiumCheckout(
  userId: string,
  planId: string,
): Promise<{ authorizationUrl: string; reference: string }> {
  await ensureIndexes();
  const c = await collections();
  const customer = await c.customers.findOne({ userId });
  if (!customer) throw new Error("ONBOARDING_REQUIRED");
  const plan = configuredPremiumPlans().find((item) => item.id === planId && item.active);
  if (!plan) throw new Error("PLAN_UNAVAILABLE");
  const reference = `tdag-${randomBytes(18).toString("hex")}`;
  const now = new Date().toISOString();
  await c.attempts.insertOne({
    id: randomUUID(),
    reference,
    userId,
    planId: plan.id,
    amountMinor: plan.amountMinor,
    currency: "KES",
    billingPeriod: plan.billingPeriod,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  });
  const callbackUrl = new URL("/premium/payment-return", appUrl()).toString();
  const checkout = await initializePaystackTransaction({
    email: customer.email,
    amountMinor: plan.amountMinor,
    reference,
    callbackUrl,
  });
  return { authorizationUrl: checkout.authorizationUrl, reference };
}

export async function applyVerifiedPremiumPayment(
  verified: VerifiedPaystackTransaction,
): Promise<"applied" | "duplicate" | "unknown"> {
  if (verified.status !== "success") return "unknown";
  await ensureIndexes();
  const c = await collections();
  const attempt = await c.attempts.findOne({ reference: verified.reference });
  if (!attempt) return "unknown";
  if (attempt.status === "paid") return "duplicate";
  if (verified.amount !== attempt.amountMinor || verified.currency !== attempt.currency)
    throw new Error("PAYMENT_MISMATCH");
  const now = new Date();
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const current = await c.attempts.findOne({ reference: verified.reference }, { session });
      if (!current) return "unknown" as const;
      if (current.status === "paid") return "duplicate" as const;
      const subscription = await c.subscriptions.findOne({ userId: current.userId }, { session });
      const remaining =
        subscription?.currentPeriodEnd && Date.parse(subscription.currentPeriodEnd) > now.getTime()
          ? new Date(subscription.currentPeriodEnd)
          : now;
      const end = periodEnd(remaining, current.billingPeriod);
      const periodStart =
        remaining.getTime() > now.getTime() && subscription?.currentPeriodStart
          ? subscription.currentPeriodStart
          : now.toISOString();
      await c.ledger.insertOne(
        {
          reference: current.reference,
          userId: current.userId,
          amountMinor: current.amountMinor,
          currency: current.currency,
          providerTransactionId: verified.id,
          paidAt: verified.paid_at ?? now.toISOString(),
          recordedAt: now.toISOString(),
        },
        { session },
      );
      await c.subscriptions.updateOne(
        { userId: current.userId },
        {
          $set: {
            userId: current.userId,
            planId: current.planId,
            status: "active",
            currentPeriodStart: periodStart,
            currentPeriodEnd: end.toISOString(),
            updatedAt: now.toISOString(),
            lastPaymentReference: current.reference,
          },
        },
        { upsert: true, session },
      );
      await c.attempts.updateOne(
        { reference: current.reference, status: { $ne: "paid" } },
        {
          $set: {
            status: "paid",
            providerTransactionId: verified.id,
            updatedAt: now.toISOString(),
          },
        },
        { session },
      );
      return "applied" as const;
    });
  } finally {
    await session.endSession();
  }
}

export async function premiumWhatsAppEligibility(
  userId: string,
  now = Date.now(),
): Promise<boolean> {
  const c = await collections();
  const [customer, subscription] = await Promise.all([
    c.customers.findOne({ userId }),
    c.subscriptions.findOne({ userId }),
  ]);
  if (!customer || !subscription) return false;
  return canReceivePremiumWhatsApp(
    {
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd,
      whatsappConsent: customer.whatsappConsent,
      phoneVerified: Boolean(
        customer.phoneVerifiedAt && customer.verifiedPhoneE164 === customer.phoneE164,
      ),
      deliveryStyle: customer.whatsappPaused ? "paused" : customer.deliveryStyle,
      phoneE164: customer.phoneE164,
    },
    now,
  );
}

export async function setPremiumWhatsAppPaused(userId: string, paused: boolean): Promise<boolean> {
  const result = await (
    await collections()
  ).customers.updateOne(
    { userId },
    { $set: { whatsappPaused: paused, updatedAt: new Date().toISOString() } },
  );
  return result.matchedCount > 0;
}

export async function stopPremiumWhatsApp(userId: string): Promise<boolean> {
  const result = await (
    await collections()
  ).customers.updateOne(
    { userId },
    {
      $set: { whatsappConsent: false, whatsappPaused: true, updatedAt: new Date().toISOString() },
      $unset: { whatsappConsentAt: "" },
    },
  );
  return result.matchedCount > 0;
}

export async function cancelPremiumAtPeriodEnd(userId: string): Promise<boolean> {
  const result = await (
    await collections()
  ).subscriptions.updateOne(
    { userId, status: { $in: ["active", "grace"] } },
    { $set: { status: "cancel_at_period_end", updatedAt: new Date().toISOString() } },
  );
  return result.modifiedCount > 0;
}

export async function pendingPremiumPaymentReferences(
  limit = 20,
  now = new Date(),
): Promise<string[]> {
  const c = await collections();
  const cutoff = new Date(now.getTime() - 5 * 60_000).toISOString();
  return (
    await c.attempts
      .find(
        { status: "pending", updatedAt: { $lte: cutoff } },
        { projection: { reference: 1, _id: 0 } },
      )
      .sort({ updatedAt: 1 })
      .limit(Math.min(Math.max(limit, 1), 50))
      .toArray()
  ).map((attempt) => attempt.reference);
}

export async function markPremiumPaymentChecked(
  reference: string,
  now = new Date(),
): Promise<void> {
  await (
    await collections()
  ).attempts.updateOne(
    { reference, status: "pending" },
    { $set: { updatedAt: now.toISOString() } },
  );
}

export async function premiumSupportSnapshot() {
  const c = await collections();
  const [customers, active, ending, expired, pending, paid, recent] = await Promise.all([
    c.customers.countDocuments(),
    c.subscriptions.countDocuments({ status: "active" }),
    c.subscriptions.countDocuments({ status: "cancel_at_period_end" }),
    c.subscriptions.countDocuments({ status: "expired" }),
    c.attempts.countDocuments({ status: "pending" }),
    c.attempts.countDocuments({ status: "paid" }),
    c.attempts
      .find(
        {},
        {
          projection: {
            _id: 0,
            reference: 1,
            status: 1,
            amountMinor: 1,
            currency: 1,
            createdAt: 1,
            updatedAt: 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray(),
  ]);
  return { customers, active, ending, expired, pending, paid, recent };
}

export async function expirePremiumPeriods(now = new Date()): Promise<number> {
  const result = await (
    await collections()
  ).subscriptions.updateMany(
    {
      status: { $in: ["active", "grace", "cancel_at_period_end"] },
      currentPeriodEnd: { $lte: now.toISOString() },
    },
    { $set: { status: "expired", updatedAt: now.toISOString() } },
  );
  return result.modifiedCount;
}
