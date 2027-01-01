import type { BillingStatus } from "./contracts";

export type PremiumEntitlement = {
  status: BillingStatus;
  currentPeriodEnd?: string;
  whatsappConsent: boolean;
  phoneVerified: boolean;
  deliveryStyle: "daily_brief" | "essential" | "active" | "breaking_only" | "paused";
  phoneE164?: string;
  suppressed?: boolean;
};

export function canReceivePremiumWhatsApp(value: PremiumEntitlement, now = Date.now()): boolean {
  return (
    (value.status === "active" ||
      value.status === "grace" ||
      value.status === "cancel_at_period_end") &&
    Boolean(value.currentPeriodEnd && Date.parse(value.currentPeriodEnd) > now) &&
    value.whatsappConsent &&
    value.phoneVerified &&
    value.deliveryStyle !== "paused" &&
    !value.suppressed &&
    Boolean(value.phoneE164 && /^\+[1-9]\d{7,14}$/.test(value.phoneE164))
  );
}

export function periodEnd(start: Date, period: "monthly" | "quarterly" | "annual"): Date {
  const months = period === "monthly" ? 1 : period === "quarterly" ? 3 : 12;
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth();
  const day = start.getUTCDate();
  const next = new Date(Date.UTC(year, month + months + 1, 0));
  return new Date(
    Date.UTC(
      year,
      month + months,
      Math.min(day, next.getUTCDate()),
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
      start.getUTCMilliseconds(),
    ),
  );
}
