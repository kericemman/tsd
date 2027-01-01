import Link from "next/link";

export const metadata = {
  title: "Payment processing",
  robots: { index: false, follow: false },
};

export default function PremiumPaymentReturn() {
  return (
    <div className="site-shell standard-content premium-return" style={{ maxWidth: 680 }}>
      <p className="eyebrow">Tech Stories Daily Premium</p>
      <h1>Payment processing</h1>
      <p>
        Thanks. We are confirming the transaction with the payment provider. Returning here does not
        activate Premium; access begins only after server verification.
      </p>
      <p>
        Check your account for the latest status. If confirmation takes longer than expected,
        contact Tech Stories Daily support with your payment reference. Do not pay again until the
        transaction is checked.
      </p>
      <p>
        <Link href="/premium/account">View Premium account →</Link>
      </p>
      <Link href="/">Back to Tech Stories Daily</Link>
    </div>
  );
}
