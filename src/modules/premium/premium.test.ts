import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { configuredPremiumPlans, premiumOnboardingSchema } from "./contracts";
import { canReceivePremiumWhatsApp, periodEnd } from "./entitlement";
import { validPaystackSignature } from "./paystack";
import { premiumDeliveryDecision } from "./delivery-policy";
import { reconcilePremiumReferences } from "./reconcile";

test("premium onboarding validates phone, distinct personas and separate consent", () => {
  const base = {
    userId: "11111111-1111-4111-8111-111111111111",
    email: "reader@example.com",
    phoneE164: "+254700123456",
    country: "KE",
    primaryPersona: "developer",
    whatsappConsent: true,
    emailConsent: false,
  };
  assert.equal(premiumOnboardingSchema.safeParse(base).success, true);
  assert.equal(
    premiumOnboardingSchema.safeParse({ ...base, phoneE164: "0700123456" }).success,
    false,
  );
  assert.equal(
    premiumOnboardingSchema.safeParse({ ...base, phoneE164: "", whatsappConsent: false }).success,
    true,
  );
  assert.equal(
    premiumOnboardingSchema.safeParse({ ...base, phoneE164: "", whatsappConsent: true }).success,
    false,
  );
  assert.equal(
    premiumOnboardingSchema.safeParse({ ...base, secondaryPersonas: ["developer"] }).success,
    false,
  );
});

test("premium plans use configured KES amounts without defaults", () => {
  assert.deepEqual(configuredPremiumPlans(""), []);
  assert.equal(
    configuredPremiumPlans(
      '[{"id":"monthly","title":"Monthly","amountMinor":10000,"currency":"KES","billingPeriod":"monthly","active":true}]',
    )[0].amountMinor,
    10000,
  );
  assert.throws(() =>
    configuredPremiumPlans(
      '[{"id":"monthly","title":"Monthly","amountMinor":10000,"currency":"USD","billingPeriod":"monthly","active":true}]',
    ),
  );
});

test("WhatsApp entitlement needs paid period, explicit consent and active delivery", () => {
  const now = Date.parse("2026-10-05T00:00:00Z");
  const base = {
    status: "active" as const,
    currentPeriodEnd: "2026-11-05T00:00:00Z",
    whatsappConsent: true,
    phoneVerified: true,
    deliveryStyle: "essential" as const,
    phoneE164: "+254700123456",
  };
  assert.equal(canReceivePremiumWhatsApp(base, now), true);
  assert.equal(canReceivePremiumWhatsApp({ ...base, status: "expired" }, now), false);
  assert.equal(canReceivePremiumWhatsApp({ ...base, whatsappConsent: false }, now), false);
  assert.equal(canReceivePremiumWhatsApp({ ...base, phoneVerified: false }, now), false);
  assert.equal(canReceivePremiumWhatsApp({ ...base, deliveryStyle: "paused" }, now), false);
  assert.equal(
    canReceivePremiumWhatsApp({ ...base, currentPeriodEnd: "2026-10-05T00:00:00Z" }, now),
    false,
  );
});

test("billing periods clamp month ends", () => {
  assert.equal(
    periodEnd(new Date("2026-01-31T12:00:00Z"), "monthly").toISOString(),
    "2026-02-28T12:00:00.000Z",
  );
});

test("Paystack webhook signature uses raw body HMAC SHA512", () => {
  const previous = process.env.PAYSTACK_SECRET_KEY;
  process.env.PAYSTACK_SECRET_KEY = "test-secret";
  try {
    const raw = '{"event":"charge.success"}';
    const signature = createHmac("sha512", "test-secret").update(raw).digest("hex");
    assert.equal(validPaystackSignature(raw, signature), true);
    assert.equal(validPaystackSignature(`${raw} `, signature), false);
  } finally {
    if (previous === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = previous;
  }
});

test("premium delivery is selective, capped, quiet and idempotent", () => {
  const story = {
    id: "story-1",
    kind: "story" as const,
    importance: 70,
    breaking: false,
    topics: ["ai"],
    personas: ["developer"],
    regions: ["KE"],
  };
  const recipient = {
    id: "reader-1",
    primaryPersona: "developer",
    secondaryPersonas: [],
    topics: ["ai"],
    regions: ["KE"],
    opportunityTypes: [],
    sentToday: 0,
    entitlement: {
      status: "active" as const,
      currentPeriodEnd: "2026-11-05T00:00:00Z",
      whatsappConsent: true,
      phoneVerified: true,
      deliveryStyle: "essential" as const,
      phoneE164: "+254700123456",
    },
  };
  const daytime = new Date("2026-10-05T10:00:00Z");
  const first = premiumDeliveryDecision(story, recipient, "v1", daytime);
  assert.equal(first.eligible, true);
  assert.equal(
    premiumDeliveryDecision(story, recipient, "v1", daytime).idempotencyKey,
    first.idempotencyKey,
  );
  assert.equal(
    premiumDeliveryDecision(story, { ...recipient, sentToday: 2 }, "v1", daytime).eligible,
    false,
  );
  assert.equal(
    premiumDeliveryDecision(story, recipient, "v1", new Date("2026-10-05T21:00:00Z")).reason,
    "Recipient quiet hours",
  );
  assert.equal(
    premiumDeliveryDecision(
      story,
      { ...recipient, entitlement: { ...recipient.entitlement, whatsappConsent: false } },
      "v1",
      daytime,
    ).eligible,
    false,
  );
});

test("reconciliation activates only provider-confirmed payments and continues after errors", async () => {
  const applied: string[] = [];
  const checked: string[] = [];
  const result = await reconcilePremiumReferences(
    ["paid", "pending", "provider-error", "duplicate"],
    {
      verify: async (reference) => {
        if (reference === "provider-error") throw new Error("Provider unavailable");
        return {
          reference,
          status: reference === "pending" ? "pending" : "success",
          amount: 10000,
          currency: "KES",
        };
      },
      apply: async (payment) => {
        applied.push(payment.reference);
        return payment.reference === "duplicate" ? "duplicate" : "applied";
      },
      markChecked: async (reference) => {
        checked.push(reference);
      },
    },
  );
  assert.deepEqual(result, { checked: 4, applied: 1, pending: 1, errors: 1 });
  assert.deepEqual(applied, ["paid", "duplicate"]);
  assert.deepEqual(checked, ["paid", "pending", "provider-error", "duplicate"]);
});
