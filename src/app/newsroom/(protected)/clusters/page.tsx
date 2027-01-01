import Link from "next/link";
import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listClusters } from "@/modules/collector/clusters";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Story clusters",
  robots: { index: false, follow: false },
};

export default async function ClustersPage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const clusters = await listClusters();
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="SOURCES & LEADS"
        title="Related leads"
        description="Possible reports about the same event, grouped for easier review. Grouping does not verify a claim."
        actions={<Link href="/newsroom/incoming">Incoming leads →</Link>}
      />
      <div className="desk-section-head">
        <div>
          <h2>Story groups</h2>
          <p>Open a group to compare its reports and research questions.</p>
        </div>
      </div>
      {clusters.length ? (
        <div className="desk-list">
          {clusters.map((cluster) => (
            <article className="desk-item" key={cluster.id}>
              <div className="desk-item-head">
                <h2>
                  <Link href={`/newsroom/clusters/${cluster.id}`}>{cluster.title}</Link>
                </h2>
                <span className="desk-status" data-state={cluster.verificationState}>
                  {cluster.verificationState.replaceAll("_", " ")}
                </span>
              </div>
              <div className="desk-meta">
                <span>
                  {cluster.candidateIds.length}{" "}
                  {cluster.candidateIds.length === 1 ? "lead" : "leads"}
                </span>
                <span>
                  {cluster.sourceIds.length} {cluster.sourceIds.length === 1 ? "source" : "sources"}
                </span>
                <span>
                  {new Date(cluster.eventAt).toLocaleDateString("en-KE", {
                    timeZone: "Africa/Nairobi",
                    dateStyle: "medium",
                  })}
                </span>
              </div>
              <div className="desk-item-actions">
                <Link href={`/newsroom/clusters/${cluster.id}`}>Review group →</Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <DeskEmpty
          title="No related leads yet"
          detail="As sources are collected, similar reports will be grouped here for review."
        />
      )}
    </main>
  );
}
