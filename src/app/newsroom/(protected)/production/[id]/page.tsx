import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import {
  getProductionControl,
  getProductionJob,
  listProductionEvents,
  listStageExecutions,
  getProductionPauseOverride,
} from "@/modules/production/store";
import { getCandidate } from "@/modules/collector/store";
import { getEvidencePack } from "@/modules/production/evidence-store";
import { EvidenceWorkspace } from "@/components/evidence-workspace";
import { ResearchWorkspace } from "@/components/research-workspace";
import { getProductionResearch, getResearchCoverage } from "@/modules/production/research-agent";
import { getCurrentCitationAudit } from "@/modules/newsroom/citation-audit-store";
import { CitationHandoffPanel } from "@/components/citation-handoff-panel";
import { getMediaPack } from "@/modules/production/media-store";
import { MediaDiscoveryWorkspace } from "@/components/media-discovery-workspace";
import { getVisualPack } from "@/modules/production/visual-store";
import { VisualCreationWorkspace } from "@/components/visual-creation-workspace";
import { getDraftPack } from "@/modules/production/draft-agent";
import { DraftWorkspace } from "@/components/draft-workspace";
import { getNewsroomStory } from "@/modules/newsroom/store";
import type { ProductionStage } from "@/modules/production/workflow";
import { DeskHeader } from "@/components/newsroom-desk";
import { EditorialExceptionDesk } from "@/components/editorial-exception-desk";
import { editorialExceptions } from "@/modules/production/editorial-exceptions";
import { ProductionControlPanel } from "@/components/production-control-panel";
import { ResolveProviderOutcome } from "@/components/resolve-provider-outcome";
import { ManagedExceptionDesk } from "@/components/managed-exception-desk";
import { listManagedExceptionsForProduction } from "@/modules/production/managed-exceptions";
import { getAutomationSettings } from "@/modules/automation/store";
import {
  getResearchRecoveryAuthorization,
  getResearchRecoveryEligibility,
  listResearchRecoveryEvents,
} from "@/modules/production/research-recovery";
import { ResearchRecoveryPanel } from "@/components/research-recovery-panel";

const productionSteps: { key: ProductionStage; label: string; anchor?: string }[] = [
  { key: "evidence", label: "Evidence", anchor: "evidence-desk" },
  { key: "research", label: "Research", anchor: "research-desk" },
  { key: "media_discovery", label: "Media", anchor: "media-desk" },
  { key: "visual_creation", label: "Visuals", anchor: "visual-desk" },
  { key: "draft", label: "Draft", anchor: "draft-desk" },
  { key: "citation", label: "Citations", anchor: "citation-desk" },
  { key: "editorial_review", label: "Editor review", anchor: "editorial-desk" },
  { key: "ready_for_owner", label: "Owner decision" },
];
const stageHelp: Record<ProductionStage, string> = {
  evidence: "Check the source material and link the claims that matter.",
  research: "Review what is supported, uncertain, and relevant to readers.",
  media_discovery: "Choose an image only when its context and rights are clear.",
  visual_creation: "Decide whether a labelled illustration would help explain the story.",
  draft: "Create a source-backed first draft for editing.",
  citation: "Check every paragraph and claim against its sources.",
  editorial_review: "Resolve the remaining editorial issues.",
  ready_for_owner: "The owner reviews the completed story before publication.",
};

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Story preparation",
  robots: { index: false, follow: false },
};

export default async function ProductionJobPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const job = await getProductionJob((await params).id);
  if (!job) notFound();
  const [
    candidate,
    events,
    evidencePack,
    research,
    mediaPack,
    visualPack,
    draftPack,
    executions,
    control,
    managedExceptions,
    automationSettings,
    pauseOverride,
    recoveryAuthorization,
    recoveryEvents,
    recoveryEligibility,
  ] = await Promise.all([
    getCandidate(job.selectedCandidateId),
    listProductionEvents(job.id),
    getEvidencePack(job.id),
    getProductionResearch(job.id),
    getMediaPack(job.id),
    getVisualPack(job.id),
    getDraftPack(job.id),
    listStageExecutions(job.id),
    getProductionControl(job.id),
    listManagedExceptionsForProduction(job.id),
    getAutomationSettings(),
    getProductionPauseOverride(),
    getResearchRecoveryAuthorization(job.id),
    listResearchRecoveryEvents(job.id),
    getResearchRecoveryEligibility(job.id),
  ]);
  const coverage = await getResearchCoverage(research);
  const boundStory = job.storyBinding ? await getNewsroomStory(job.storyBinding.storyId) : null;
  const citationAudit =
    ["citation", "editorial_review"].includes(job.stage) && job.storyBinding
      ? await getCurrentCitationAudit(job.storyBinding.storyId)
      : null;
  const exceptions =
    job.stage === "editorial_review"
      ? editorialExceptions({
          job,
          story: boundStory,
          audit: citationAudit,
          media: mediaPack,
          visual: visualPack,
          draft: draftPack,
        })
      : [];
  const activeStep = productionSteps.findIndex((step) => step.key === job.stage);
  const activeAnchor = productionSteps[activeStep]?.anchor;
  const latestResearchExecution = executions
    .filter((execution) => execution.stage === "research")
    .sort((left, right) => right.attempt - left.attempt)[0];
  const researchProviderResponded = Boolean(
    job.stage === "research" &&
    job.state === "failed" &&
    latestResearchExecution?.providerRequestId,
  );

  return (
    <main className="newsroom-shell desk-page production-job-page">
      <DeskHeader
        title={candidate?.title ?? "Chosen topic"}
        description={stageHelp[job.stage]}
        actions={
          <div className="production-header-actions">
            <Link href={`/newsroom/incoming/${job.selectedCandidateId}`}>See the topic</Link>
          </div>
        }
      />
      <nav className="production-step-nav" aria-label="Story production stages">
        <ol>
          {productionSteps.map((step, index) => (
            <li
              key={step.key}
              data-state={
                index < activeStep ? "complete" : index === activeStep ? "current" : "future"
              }
            >
              {step.anchor && index === activeStep ? (
                <a
                  href={`#${step.anchor}`}
                  aria-current={index === activeStep ? "step" : undefined}
                >
                  <span>{index + 1}</span>
                  {step.label}
                </a>
              ) : (
                <span>
                  <span>{index + 1}</span>
                  {step.label}
                  {control.pausedStages?.includes(step.key) && <small>Paused</small>}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {job.stage === "citation" && job.storyBinding && (
        <div id="citation-desk" className="production-stage-card" data-current="true">
          <CitationHandoffPanel
            jobId={job.id}
            storyId={job.storyBinding.storyId}
            revision={job.storyBinding.revision}
            sources={
              boundStory?.sources.map(({ id, title, publisher, url }) => ({
                id,
                title,
                publisher,
                url,
              })) ?? []
            }
            auditId={
              citationAudit?.revision === job.storyBinding.revision ? citationAudit.id : undefined
            }
            blockingCount={
              citationAudit?.findings.filter((finding) => finding.severity === "blocking").length ??
              0
            }
            canResolve={["super_admin", "editor"].includes(actor.role) && job.state === "queued"}
          />
        </div>
      )}
      <div className="production-job-grid production-focus-grid">
        <section className="desk-item">
          <h2>{productionSteps[activeStep]?.label}</h2>
          <p>{stageHelp[job.stage]}</p>
          <span className="nr-status" data-status={job.state}>
            {job.state.replaceAll("_", " ")}
          </span>
          {job.issue && (
            <p role="alert" className="form-error">
              {job.issue.code}:{" "}
              {researchProviderResponded
                ? "The provider returned a response, but it did not pass the required research output validation. This attempt cannot be retried. Review the evidence and recorded attempt details."
                : job.issue.detail}
            </p>
          )}
          {job.cancellationRequest && (
            <p role="status">
              Cancellation {job.cancellationRequest.status.replaceAll("_", " ")}:{" "}
              {job.cancellationRequest.note}
              {job.cancellationRequest.status === "requested" &&
                " A provider call already in progress may continue and require review."}
            </p>
          )}
        </section>
        <details className="desk-form-disclosure production-sources">
          <summary>Source material ({job.sourceSnapshots.length})</summary>
          <ul className="production-source-list">
            {job.sourceSnapshots.map((source) => (
              <li key={source.candidateId}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title}
                </a>
                <small>
                  {source.publisher} · {source.authority.replaceAll("_", " ")} · detected{" "}
                  {new Date(source.detectedAt).toLocaleString("en-KE", {
                    timeZone: "Africa/Nairobi",
                  })}
                </small>
              </li>
            ))}
          </ul>
        </details>
      </div>
      <details id="evidence-desk" className="production-stage-card" open={job.stage === "evidence"}>
        <summary>Evidence {activeStep > 0 ? "· completed" : "· current step"}</summary>
        <EvidenceWorkspace job={job} pack={evidencePack} role={actor.role} />
      </details>
      <details id="research-desk" className="production-stage-card" open={job.stage === "research"}>
        <summary>
          Research{" "}
          {activeStep > 1 ? "· completed" : activeStep === 1 ? "· current step" : "· upcoming"}
        </summary>
        <ResearchWorkspace
          job={job}
          research={research}
          evidence={evidencePack}
          coverage={coverage}
          providerResponded={researchProviderResponded}
        />
      </details>
      {(job.stage === "media_discovery" || mediaPack) && (
        <details
          id="media-desk"
          className="production-stage-card"
          open={job.stage === "media_discovery"}
        >
          <summary>Media {activeStep > 2 ? "· completed" : "· current step"}</summary>
          <MediaDiscoveryWorkspace
            job={job}
            initialPack={mediaPack}
            canReview={["super_admin", "editor"].includes(actor.role)}
          />
        </details>
      )}
      {(job.stage === "visual_creation" || visualPack) && (
        <details
          id="visual-desk"
          className="production-stage-card"
          open={job.stage === "visual_creation"}
        >
          <summary>Visuals {activeStep > 3 ? "· completed" : "· current step"}</summary>
          <VisualCreationWorkspace
            job={job}
            initialPack={visualPack}
            canReview={["super_admin", "editor"].includes(actor.role)}
          />
        </details>
      )}
      {(job.stage === "draft" || draftPack) && (
        <details id="draft-desk" className="production-stage-card" open={job.stage === "draft"}>
          <summary>Draft {activeStep > 4 ? "· completed" : "· current step"}</summary>
          <DraftWorkspace
            job={job}
            initialPack={draftPack}
            canGenerate={["super_admin", "editor"].includes(actor.role)}
            facts={research?.supportedFacts.map((fact) => fact.text) ?? []}
            sources={Object.fromEntries(
              evidencePack?.documents.map((document) => [
                document.id,
                `${document.publisher}: ${document.title}`,
              ]) ?? [],
            )}
            latestStoryRevision={boundStory?.revision}
          />
        </details>
      )}
      {job.stage === "editorial_review" && (
        <div id="editorial-desk" className="production-stage-card" data-current="true">
          <EditorialExceptionDesk
            jobId={job.id}
            storyId={job.storyBinding?.storyId}
            issues={exceptions}
            canSignOff={["super_admin", "editor"].includes(actor.role) && job.state === "queued"}
            canRetry={
              ["super_admin", "editor"].includes(actor.role) && job.state === "needs_attention"
            }
            currentRevision={boundStory?.revision}
            boundRevision={job.storyBinding?.revision}
            needsOwnerPreparation={
              (boundStory?.status === "editorial_review" &&
                boundStory.revision === job.storyBinding?.revision) ||
              (boundStory?.status === "ready_for_review" &&
                boundStory.revision === (job.storyBinding?.revision ?? 0) + 1)
            }
          />
        </div>
      )}
      <details
        className="desk-form-disclosure production-controls"
        open={
          control.paused ||
          automationSettings.globalPaused ||
          Boolean(job.issue) ||
          executions.some((execution) => execution.status === "uncertain")
        }
      >
        <summary>Pause, retry and problems</summary>
        <ProductionControlPanel
          productionId={job.id}
          initialPaused={control.paused}
          initialPausedStages={control.pausedStages ?? []}
          currentStage={job.stage}
          cancellationRequested={job.cancellationRequest?.status === "requested"}
          reason={control.reason}
          canControl={["super_admin", "editor"].includes(actor.role)}
          globalPaused={automationSettings.globalPaused}
          pauseOverride={pauseOverride}
          selectionMode={job.selectionMode}
          canGrantPauseOverride={actor.role === "super_admin"}
        />
        {(recoveryEligibility.eligible || recoveryAuthorization || recoveryEvents.length > 0) && (
          <ResearchRecoveryPanel
            productionId={job.id}
            canAuthorize={actor.role === "super_admin"}
            authorization={recoveryAuthorization}
            events={recoveryEvents}
            eligible={recoveryEligibility.eligible}
            eligibilityReason={recoveryEligibility.reason}
          />
        )}
        <section className="production-execution-history" aria-labelledby="execution-history-title">
          <div>
            <h2 id="execution-history-title">What ran</h2>
            <p>Finishing a step never approves or publishes a story.</p>
          </div>
          {executions.length ? (
            <ol>
              {executions.map((execution) => (
                <li key={execution.executionId} data-state={execution.status}>
                  <strong>
                    {execution.executionClass === "authorized_recovery"
                      ? "Authorized research recovery"
                      : execution.stage.replaceAll("_", " ")}
                  </strong>
                  <span>
                    Attempt {execution.attempt} · {execution.status.replaceAll("_", " ")}
                  </span>
                  {execution.errorCode && (
                    <span>
                      {execution.errorCode}: {execution.detail}
                    </span>
                  )}
                  {execution.outputRef && <span>Artifact saved: {execution.outputRef}</span>}
                  {execution.providerStartedAt && (
                    <span>Provider request started: {execution.providerStartedAt}</span>
                  )}
                  {execution.providerRequestId && (
                    <span>Provider request reference: {execution.providerRequestId}</span>
                  )}
                  {execution.status === "uncertain" &&
                    ["super_admin", "editor"].includes(actor.role) &&
                    (execution.providerRequestId ? (
                      <p role="status">
                        The provider returned a response for this attempt. It cannot be marked as
                        unexecuted or retried through this control; review the recorded failure.
                      </p>
                    ) : (
                      <ResolveProviderOutcome
                        productionId={job.id}
                        executionId={execution.executionId}
                      />
                    ))}
                  <time dateTime={execution.updatedAt}>
                    {new Date(execution.updatedAt).toLocaleString("en-KE", {
                      timeZone: "Africa/Nairobi",
                    })}
                  </time>
                </li>
              ))}
            </ol>
          ) : (
            <p>Nothing has run yet.</p>
          )}
        </section>
        <section
          className="production-execution-history"
          aria-labelledby="managed-exceptions-title"
        >
          <div>
            <h2 id="managed-exceptions-title">Problems</h2>
          </div>
          <ManagedExceptionDesk
            rows={managedExceptions.records}
            staff={managedExceptions.staff}
            canManage={["super_admin", "editor"].includes(actor.role)}
          />
        </section>
      </details>
      <details className="desk-form-disclosure production-audit">
        <summary>Activity history</summary>
        <ol className="production-event-list">
          {events.map((event) => (
            <li key={event.id}>
              <strong>{event.action.replaceAll("_", " ")}</strong>
              <span>
                {new Date(event.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} · step{" "}
                {event.stage.replaceAll("_", " ")}
              </span>
            </li>
          ))}
        </ol>
      </details>
    </main>
  );
}
