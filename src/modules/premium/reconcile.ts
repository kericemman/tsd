import {
  applyVerifiedPremiumPayment,
  markPremiumPaymentChecked,
  pendingPremiumPaymentReferences,
} from "./store";
import { verifyPaystackTransaction } from "./paystack";
import type { VerifiedPaystackTransaction } from "./paystack";

export type PremiumReconciliationResult = {
  checked: number;
  applied: number;
  pending: number;
  errors: number;
};

export async function reconcilePremiumReferences(
  references: string[],
  operations: {
    verify: (reference: string) => Promise<VerifiedPaystackTransaction>;
    apply: (payment: VerifiedPaystackTransaction) => Promise<"applied" | "duplicate" | "unknown">;
    markChecked: (reference: string) => Promise<void>;
  },
): Promise<PremiumReconciliationResult> {
  const result = { checked: 0, applied: 0, pending: 0, errors: 0 };
  for (const reference of references) {
    result.checked += 1;
    try {
      const payment = await operations.verify(reference);
      if (payment.status === "success") {
        const applied = await operations.apply(payment);
        if (applied === "applied") result.applied += 1;
      } else result.pending += 1;
    } catch {
      result.errors += 1;
    }
    try {
      await operations.markChecked(reference);
    } catch {
      result.errors += 1;
    }
  }
  return result;
}

export async function reconcilePendingPremiumPayments(
  limit = 20,
): Promise<PremiumReconciliationResult> {
  if (!process.env.PAYSTACK_SECRET_KEY) return { checked: 0, applied: 0, pending: 0, errors: 0 };
  return reconcilePremiumReferences(await pendingPremiumPaymentReferences(limit), {
    verify: verifyPaystackTransaction,
    apply: applyVerifiedPremiumPayment,
    markChecked: markPremiumPaymentChecked,
  });
}
