import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { getCandidate, getSource } from "@/modules/collector/store";
import { getCluster } from "@/modules/collector/clusters";
import { latestCandidateClassifications } from "@/modules/ai/classification";
import { getProductionJobForLead } from "@/modules/production/store";
import { getCandidateEmbedding, similarCandidates } from "@/modules/ai/vectors";
import { EmbedCandidateButton } from "@/components/embed-candidate-button";
import { LeadReviewCard } from "@/components/lead-review-card";
import { DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Source lead",
  robots: { index: false, follow: false },
};

export default async function CandidatePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const id = (await params).id;
  const candidate = await getCandidate(id);
  if (!candidate) notFound();
  const [embedding, similar, source, cluster, classifications, job] = await Promise.all([
    getCandidateEmbedding(id),
    similarCandidates(id),
    getSource(candidate.sourceId),
    candidate.clusterId ? getCluster(candidate.clusterId) : Promise.resolve(null),
    latestCandidateClassifications([id]),
    getProductionJobForLead({ candidateId: id, clusterId: candidate.clusterId }),
  ]);
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        title={candidate.title}
        description={`${candidate.sourceName} · ${candidate.region} · not checked yet`}
        actions={<Link href="/newsroom/incoming">Back to topics</Link>}
      />
      <LeadReviewCard
        candidate={candidate}
        source={source}
        classification={classifications.get(id)}
        clusterSize={cluster?.candidates.length}
        job={job}
        canPrepare={["super_admin", "editor"].includes(actor.role)}
      />
      <details className="desk-form-disclosure">
        <summary>The original report</summary>
        <p>{candidate.summary || "No summary supplied by the source."}</p>
        <p>
          <a href={candidate.canonicalUrl} target="_blank" rel="noopener noreferrer">
            Read the original
          </a>
        </p>
        <p className="newsroom-note">
          Detected{" "}
          {new Date(candidate.detectedAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} ·{" "}
          {candidate.status} · {candidate.verificationState}
          {candidate.clusterId && (
            <>
              {" "}
              · <Link href={`/newsroom/clusters/${candidate.clusterId}`}>View cluster</Link>
            </>
          )}
        </p>
      </details>
      <details className="desk-form-disclosure research-panel">
        <summary>Related topics</summary>
        <div className="research-heading">
          <EmbedCandidateButton candidateId={id} />
        </div>
        <p className="newsroom-note">
          Finds topics that may be about the same news. Check them yourself.
        </p>
        {embedding && (
          <p className="newsroom-note">
            Related-lead search updated{" "}
            {new Date(embedding.updatedAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
          </p>
        )}
        {similar.status === "missing_embedding" && (
          <p>Build a vector for this lead to search for related items.</p>
        )}
        {similar.status === "stale_embedding" && (
          <p>
            This lead changed after its vector was built. Rebuild it before searching for related
            items.
          </p>
        )}
        {similar.status === "index_unavailable" && (
          <p>Atlas Vector Search is not ready. The saved lead and vector remain available.</p>
        )}
        {similar.status === "ready" &&
          (similar.matches.length ? (
            <ul className="similar-leads">
              {similar.matches.map(({ candidate: match, score }) => (
                <li key={match.id}>
                  <Link href={`/newsroom/incoming/${match.id}`}>{match.title}</Link>
                  <span>
                    {match.sourceName} · similarity score {score.toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>No related indexed leads found yet.</p>
          ))}
      </details>
    </main>
  );
}
