import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listOpportunities } from "@/modules/collector/opportunities";
import { OpportunityForm, VerifyOpportunity } from "@/components/opportunity-controls";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Opportunities",
  robots: { index: false, follow: false },
};
export default async function OpportunitiesPage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const opportunities = await listOpportunities();
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="DISCOVERY"
        title="Opportunities"
        description="Review grants, programmes, jobs and events against their official pages before using them in coverage."
      />
      <div className="desk-section-head">
        <div>
          <h2>Proposals</h2>
          <p>Verification here records a source check; it does not publish anything.</p>
        </div>
      </div>
      {opportunities.length ? (
        <div className="desk-list">
          {opportunities.map((item) => (
            <article className="desk-item" key={item.id}>
              <div className="desk-item-head">
                <h2>{item.title}</h2>
                <span className="desk-status" data-state={item.status}>
                  {item.status}
                </span>
              </div>
              <div className="desk-meta">
                <span>{item.kind.replaceAll("_", " ")}</span>
                <span>{item.location}</span>
                <span>
                  Deadline{" "}
                  {new Date(item.deadlineAt).toLocaleDateString("en-KE", {
                    timeZone: "Africa/Nairobi",
                    dateStyle: "medium",
                  })}
                </span>
              </div>
              <div className="desk-item-actions">
                <a href={item.officialUrl} target="_blank" rel="noopener noreferrer">
                  Official page ↗
                </a>
              </div>
              <details className="desk-disclosure">
                <summary>Eligibility and review</summary>
                <p>
                  <strong>Eligibility:</strong> {item.eligibility}
                </p>
                <p>
                  <strong>Fee:</strong> {item.fee} · <strong>Funding:</strong> {item.funding}
                </p>
                {item.notes && <p>{item.notes}</p>}
                {item.status === "proposed" && ["super_admin", "editor"].includes(actor.role) && (
                  <VerifyOpportunity id={item.id} />
                )}
              </details>
            </article>
          ))}
        </div>
      ) : (
        <DeskEmpty
          title="No opportunity proposals"
          detail="Add an official opportunity below when it is relevant to TSD readers."
        />
      )}
      <details className="desk-form-disclosure">
        <summary>Add an opportunity</summary>
        <OpportunityForm />
      </details>
    </main>
  );
}
