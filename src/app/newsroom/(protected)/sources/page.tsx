import Link from "next/link";
import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listFetches, listSources } from "@/modules/collector/store";
import { SourceControls, SourceForm } from "@/components/collector-controls";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sources", robots: { index: false, follow: false } };

export default async function SourcesPage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const sources = await listSources();
  const histories = await Promise.all(sources.map((source) => listFetches(source.id, 3)));
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="SOURCES & LEADS"
        title="Sources"
        description="Manage the approved feeds and official sites that bring leads into the newsroom."
        actions={<Link href="/newsroom/collector">Collector status →</Link>}
      />
      <div className="desk-section-head">
        <div>
          <h2>Registered sources</h2>
          <p>Only active sources are collected automatically.</p>
        </div>
      </div>
      {sources.length ? (
        <div className="desk-list">
          {sources.map((source, index) => (
            <article className="desk-item" key={source.id}>
              <div className="desk-item-head">
                <h2>{source.name}</h2>
                <span className="desk-status" data-state={source.status}>
                  {source.status}
                </span>
              </div>
              <div className="desk-meta">
                <span>{source.type.toUpperCase()}</span>
                <span>{source.region}</span>
                <span>{source.topics.join(", ") || "No topics"}</span>
              </div>
              <div className="desk-item-actions">
                <a href={source.homepage} target="_blank" rel="noopener noreferrer">
                  Visit source ↗
                </a>
              </div>
              <details className="desk-disclosure">
                <summary>Settings and recent activity</summary>
                {source.accessNotes && <p>{source.accessNotes}</p>}
                <p>
                  Next check:{" "}
                  {source.nextFetchAt
                    ? new Date(source.nextFetchAt).toLocaleString("en-KE", {
                        timeZone: "Africa/Nairobi",
                      })
                    : "Not scheduled"}
                </p>
                {histories[index].length > 0 ? (
                  <ul>
                    {histories[index].map((fetch) => (
                      <li key={fetch.id}>
                        {new Date(fetch.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}{" "}
                        · {fetch.status} · {fetch.inserted} new leads
                        {fetch.error ? ` · ${fetch.error}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No checks recorded yet.</p>
                )}
                {["super_admin", "editor"].includes(actor.role) && (
                  <SourceControls source={source} />
                )}
              </details>
            </article>
          ))}
        </div>
      ) : (
        <DeskEmpty
          title="No sources registered"
          detail="Add a source below, then review and activate it before collection begins."
        />
      )}
      {["super_admin", "editor"].includes(actor.role) && (
        <details className="desk-form-disclosure">
          <summary>Add a source</summary>
          <SourceForm />
        </details>
      )}
    </main>
  );
}
