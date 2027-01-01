import { z } from "zod";
import { personaSchema } from "@/modules/domain/contracts";

export const premiumOnboardingSchema = z
  .object({
    userId: z.uuid(),
    email: z.email().max(254),
    phoneE164: z.union([z.string().regex(/^\+[1-9]\d{7,14}$/), z.literal("")]),
    country: z.string().trim().length(2),
    primaryPersona: personaSchema,
    secondaryPersonas: z.array(personaSchema).max(3).default([]),
    topics: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
    regions: z.array(z.string().trim().min(2).max(80)).max(20).default([]),
    opportunityTypes: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    deliveryStyle: z
      .enum(["daily_brief", "essential", "active", "breaking_only"])
      .default("essential"),
    whatsappConsent: z.boolean(),
    emailConsent: z.boolean(),
  })
  .superRefine((value, context) => {
    if (value.secondaryPersonas.includes(value.primaryPersona))
      context.addIssue({
        code: "custom",
        path: ["secondaryPersonas"],
        message: "Primary persona cannot also be secondary",
      });
    if (value.whatsappConsent && !value.phoneE164)
      context.addIssue({
        code: "custom",
        path: ["phoneE164"],
        message: "WhatsApp number is required when WhatsApp delivery is enabled",
      });
  });

export const premiumPlanSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,50}$/),
  title: z.string().trim().min(1).max(100),
  amountMinor: z.number().int().positive(),
  currency: z.literal("KES"),
  billingPeriod: z.enum(["monthly", "quarterly", "annual"]),
  active: z.boolean(),
});
export const premiumPlansSchema = z
  .array(premiumPlanSchema)
  .max(20)
  .superRefine((plans, context) => {
    const ids = new Set<string>();
    for (const [index, plan] of plans.entries()) {
      if (ids.has(plan.id))
        context.addIssue({ code: "custom", path: [index, "id"], message: "Duplicate plan ID" });
      ids.add(plan.id);
    }
  });

export type PremiumPlan = z.infer<typeof premiumPlanSchema>;
export type PremiumOnboarding = z.infer<typeof premiumOnboardingSchema>;
export type BillingStatus =
  "pending" | "active" | "past_due" | "grace" | "cancel_at_period_end" | "canceled" | "expired";

export function configuredPremiumPlans(source = process.env.PREMIUM_PLANS_JSON): PremiumPlan[] {
  if (!source?.trim()) return [];
  return premiumPlansSchema.parse(JSON.parse(source));
}
