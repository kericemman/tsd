import Link from "next/link";
import Image from "next/image";
import { PremiumHeroGallery } from "@/components/premium-hero-gallery";
import { currentPremiumUser } from "@/modules/premium/auth";
import { configuredPremiumPlans } from "@/modules/premium/contracts";

export const metadata = {
  title: "Premium",
  description: "Personalized technology intelligence for Kenya, Africa and the world.",
  robots: { index: false, follow: false },
};

const benefits = [
  {
    state: "In development",
    title: "A sharper signal",
    text: "Follow technology shifts that connect to your role, interests and region.",
  },
  {
    state: "Editorial foundation",
    title: "Context you can trust",
    text: "TSD reporting and explainers keep the source trail visible and the significance clear.",
  },
  {
    state: "Planned",
    title: "Briefings built around you",
    text: "Curated daily or weekly intelligence with industry focus and emerging opportunities.",
  },
  {
    state: "Planned",
    title: "Delivery on your terms",
    text: "Email briefings and opt-in WhatsApp updates are planned. They are not active yet.",
  },
];

const faqs = [
  [
    "Will ordinary news articles remain free?",
    "Yes. Public Tech Stories Daily reporting remains free to read.",
  ],
  [
    "What does Premium include today?",
    "Premium personalization and delivery are still being prepared. The public account currently supports saving preferences and managing account details; paid access is not enabled.",
  ],
  [
    "How will personalized updates work?",
    "You will be able to choose topics, regions and delivery frequency. Preference controls are being prepared; saving preferences will not activate a briefing.",
  ],
  [
    "Which delivery channels will be available?",
    "The website is available now. Email and WhatsApp briefings are planned but disabled. WhatsApp will only be sent after you explicitly opt in and delivery is verified.",
  ],
  [
    "How will payment and cancellation work?",
    "Pricing and payment options will be shown before checkout. Checkout is disabled and no subscription is being sold; account cancellation controls will be available if paid plans launch.",
  ],
  [
    "Do I need an account to read TSD?",
    "No. Public stories and the TSD Brief remain free to read. An account is for managing preferences and future member features.",
  ],
];

function money(amountMinor: number) {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}

export default async function PremiumPage() {
  const user = await currentPremiumUser().catch(() => null);
  const plans = configuredPremiumPlans().filter((plan) => plan.active);
  const checkoutOpen = process.env.PREMIUM_CHECKOUT_OPEN === "true";
  const registrationOpen = process.env.PUBLIC_ACCOUNTS_OPEN === "true";
  const destination = "/premium/account";
  const authHref = user
    ? destination
    : registrationOpen
      ? `/register?returnTo=${encodeURIComponent(destination)}`
      : `/sign-in?returnTo=${encodeURIComponent(destination)}`;

  return (
    <div className="premium-landing">
      <section className="premium-hero">
        <div className="site-shell premium-hero-grid">
          <div className="premium-hero-copy">
            <p className="eyebrow">TECH STORIES DAILY / PREMIUM</p>
            <h1>
              See the signal. <em>Understand what comes next.</em>
            </h1>
            <p className="premium-hero-lede">
              A more focused view of technology developments shaping Kenya, Africa and the world —
              with context for the decisions ahead.
            </p>
            <div className="premium-hero-actions">
              <Link className="premium-cta" href={authHref}>
                {user ? "Open your account" : registrationOpen ? "Create your account" : "Sign in"}{" "}
                <span aria-hidden="true">↗</span>
              </Link>
              <Link className="premium-quiet-link" href="/latest">
                Read the latest stories →
              </Link>
            </div>
            <p className="premium-hero-fine">
              Public reporting remains free. Premium features are being built and are not yet sold
              or delivered.
            </p>
          </div>
          <PremiumHeroGallery />
        </div>
      </section>

      <section className="site-shell premium-benefits">
        <div className="premium-section-heading">
          <p className="eyebrow">A more useful signal</p>
          <h2>Built around what matters to you.</h2>
          <p>
            Clear status labels distinguish the editorial foundation from features still being
            prepared.
          </p>
        </div>
        <div className="premium-benefit-layout">
          <figure className="premium-signal-visual">
            <Image
              src="/premium/visuals/orange-signal-layers.webp"
              alt="A bright orange signal rising through layered fields of data"
              fill
              sizes="(max-width: 760px) 100vw, 40vw"
            />
          </figure>
          <div className="premium-benefit-grid">
            {benefits.map((benefit, index) => (
              <article key={benefit.title}>
                <span>
                  {String(index + 1).padStart(2, "0")} / {benefit.state}
                </span>
                <h3>{benefit.title}</h3>
                <p>{benefit.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="premium-how">
        <div className="site-shell premium-how-grid">
          <div>
            <p className="eyebrow">The experience</p>
            <h2>Personal intelligence, with you in control.</h2>
            <p>
              Choose topics and regions, set a useful rhythm and select a delivery channel when each
              service is ready.
            </p>
            <figure className="premium-reading-visual">
              <Image
                src="/premium/visuals/premium-reading-experience.webp"
                alt="Tech Stories Daily shown as a considered, responsive reading experience across laptop and phone"
                fill
                sizes="(max-width: 900px) 100vw, 44vw"
              />
            </figure>
          </div>
          <ol>
            <li>
              <strong>Choose your focus</strong>
              <span>Interests, regions and opportunity types.</span>
            </li>
            <li>
              <strong>Set your rhythm</strong>
              <span>Daily, weekly or essential updates — planned.</span>
            </li>
            <li>
              <strong>Stay in control</strong>
              <span>Manage your preferences and consent in your account.</span>
            </li>
          </ol>
        </div>
      </section>

      <section className="site-shell premium-plans-section">
        <div className="premium-plans-intro">
          <div className="premium-section-heading">
            <p className="eyebrow">Plans</p>
            <h2>Pricing will be clear before checkout opens.</h2>
            <p>
              Any displayed amounts come directly from the configured plan catalogue. Payment
              remains disabled until its integration is verified.
            </p>
          </div>
          <figure className="premium-levels-visual">
            <Image
              src="/premium/visuals/membership-levels.webp"
              alt="Three ascending membership slabs in TSD ink, paper and signal orange"
              fill
              sizes="(max-width: 760px) 100vw, 42vw"
            />
          </figure>
        </div>
        {plans.length ? (
          <div className="premium-configured-plans">
            {plans.map((plan) => (
              <article key={plan.id}>
                <p className="eyebrow">{plan.billingPeriod}</p>
                <h3>{plan.title}</h3>
                <strong>
                  {money(plan.amountMinor)} <small>/ {plan.billingPeriod}</small>
                </strong>
                <p>Checkout {checkoutOpen ? "is enabled" : "is not yet available"}.</p>
                {checkoutOpen ? (
                  <Link
                    href={`${authHref}${authHref.includes("?") ? "&" : "?"}plan=${encodeURIComponent(plan.id)}`}
                  >
                    Continue with this plan
                  </Link>
                ) : (
                  <span className="premium-launch-badge">Checkout opening later</span>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="premium-notice">
            Plan catalogue is not configured yet. No prices are being advertised.
          </p>
        )}
        <div className="premium-access-compare">
          <article>
            <p className="eyebrow">Free access</p>
            <h3>Read TSD</h3>
            <p>
              Public reporting, explainers and the TSD Brief remain available without a
              subscription.
            </p>
          </article>
          <article>
            <p className="eyebrow">Premium access</p>
            <h3>Personalized intelligence</h3>
            <p>
              Preferences and account foundations exist. Briefing delivery, paid access and WhatsApp
              remain upcoming.
            </p>
          </article>
        </div>
      </section>

      <section className="site-shell premium-faq">
        <div className="premium-faq-intro">
          <p className="eyebrow">Good to know</p>
          <h2>Questions, answered.</h2>
          <p>What is included, what is still being prepared, and what to expect next.</p>
        </div>
        <div className="premium-faq-grid">
          {faqs.map(([question, answer]) => (
            <details key={question}>
              <summary>
                <span>{question}</span>
                <span aria-hidden="true" className="premium-faq-icon" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="site-shell premium-close premium-close-with-image">
        <div className="premium-close-image">
          <Image
            src="/premium/visuals/nairobi-skyline-blue-hour.webp"
            alt="Nairobi skyline at blue hour, representing the local lens of Tech Stories Daily"
            fill
            sizes="(max-width: 600px) 100vw, 100vw"
          />
        </div>
        <div className="premium-close-content">
          <p className="eyebrow">Start with TSD</p>
          <h2>{user ? "Your account is ready." : "Stay informed, without the noise."}</h2>
          <p>
            Create an account to save your preferences. Registration does not grant paid access or
            activate messaging.
          </p>
          <div>
            <Link className="premium-cta" href={authHref}>
              {user ? "Manage your account" : registrationOpen ? "Create an account" : "Sign in"}
            </Link>
            <Link className="premium-quiet-link" href="/editorial-policy">
              How we report →
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
