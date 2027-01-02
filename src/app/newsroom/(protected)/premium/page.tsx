import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { premiumSupportSnapshot } from "@/modules/premium/store";
import { SubmitButton } from "@/components/newsroom-action";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Premium operations",
  robots: { index: false, follow: false },
};
export default async function PremiumOperations({
  searchParams,
}: {
  searchParams: Promise<{ checked?: string; applied?: string; errors?: string; error?: string }>;
}) {
  const actor = await currentStaff();
  if (!actor?.active) redirect("/newsroom/sign-in");
  if (actor.role !== "super_admin") redirect("/newsroom");
  const [data, params] = await Promise.all([premiumSupportSnapshot(), searchParams]);
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        title="Payments"
        description="Resolve pending payments and inspect recent attempts. Subscription access follows verified payment records."
      />
      <section className="desk-item" aria-labelledby="payment-check-heading">
        <div className="desk-item-head">
          <h2 id="payment-check-heading">Check pending payments</h2>
          <span className="nr-status" data-status={data.pending > 0 ? "pending" : "active"}>
            {data.pending} pending
          </span>
        </div>
        <p>
          Ask Paystack to verify stored payment references. Access changes only when its response
          matches the recorded amount and currency.
        </p>
        {!process.env.PAYSTACK_SECRET_KEY && (
          <p role="alert" className="premium-notice">
            Paystack is not configured; payment checks are unavailable.
          </p>
        )}
        {params.checked && (
          <p role="status" className="form-success">
            Checked {params.checked}; confirmed {params.applied ?? "0"}; errors{" "}
            {params.errors ?? "0"}.
          </p>
        )}
        {params.error && (
          <p role="alert" className="form-error">
            The check could not finish. Review Paystack and worker logs.
          </p>
        )}
        <form action="/api/newsroom/premium/reconcile" method="post" className="desk-item-actions">
          <SubmitButton working="Checking…" disabled={!process.env.PAYSTACK_SECRET_KEY}>
            Check payments
          </SubmitButton>
        </form>
      </section>
      <div className="desk-section-head">
        <div>
          <h2>Recent payment attempts</h2>
          <p>Use the reference and status to investigate a customer report.</p>
        </div>
      </div>
      {data.recent.length ? (
        <div className="newsroom-table-wrap">
          <table className="newsroom-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Status</th>
                <th>Amount</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {data.recent.map((attempt) => (
                <tr key={attempt.reference}>
                  <td>
                    <code>{attempt.reference}</code>
                  </td>
                  <td>{attempt.status.replaceAll("_", " ")}</td>
                  <td>KES {(attempt.amountMinor / 100).toLocaleString("en-KE")}</td>
                  <td>
                    {new Date(attempt.createdAt).toLocaleString("en-KE", {
                      timeZone: "Africa/Nairobi",
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <DeskEmpty
          title="No payment attempts yet"
          detail="Attempts will appear here after a customer starts checkout."
        />
      )}
      <details className="desk-form-disclosure">
        <summary>Subscription totals</summary>
        <p>
          {data.customers} customer profiles · {data.active} active · {data.ending} ending ·{" "}
          {data.expired} expired · {data.paid} paid attempts
        </p>
      </details>
    </main>
  );
}
