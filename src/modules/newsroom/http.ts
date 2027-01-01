import { currentStaff } from "./auth";
import { sameOrigin } from "./security";
import { ZodError } from "zod";

export async function staffMutation(request: Request) {
  if (!sameOrigin(request))
    return { error: Response.json({ code: "BAD_ORIGIN" }, { status: 403 }) };
  const actor = await currentStaff();
  if (!actor?.active) return { error: Response.json({ code: "UNAUTHORIZED" }, { status: 401 }) };
  return { actor };
}

export async function readJson(request: Request): Promise<unknown> {
  if (!(request.headers.get("content-type") ?? "").includes("application/json"))
    throw new Error("INVALID_CONTENT_TYPE");
  const body = await request.text();
  if (body.length > 1_000_000) throw new Error("PAYLOAD_TOO_LARGE");
  return JSON.parse(body);
}

export function newsroomError(error: unknown): Response {
  if (error instanceof ZodError)
    return Response.json(
      {
        code: "INVALID_INPUT",
        fields: error.issues.map((issue) => ({
          field: issue.path.join(".") || "$",
          code: issue.code,
        })),
      },
      { status: 400 },
    );
  const code = error instanceof Error ? error.message : "UNKNOWN";
  const status =
    code === "NOT_FOUND"
      ? 404
      : code === "REVISION_CONFLICT" ||
          code === "NOT_FOUND_OR_EXPIRED" ||
          code === "CANDIDATE_UNAVAILABLE" ||
          code === "CLUSTER_MISMATCH" ||
          code === "SOURCE_NOT_ACTIVE" ||
          code === "VERSION_CONFLICT" ||
          code === "DAILY_ALREADY_RUNNING" ||
          code === "DAILY_ALREADY_READY" ||
          code === "DAILY_SWITCHED_OFF" ||
          code === "PAUSE_OVERRIDE_ALREADY_ACTIVE" ||
          code === "PAUSE_OVERRIDE_UNAVAILABLE" ||
          code === "OVERRIDE_JOB_UNAVAILABLE" ||
          code === "GLOBAL_PAUSE_NOT_ACTIVE" ||
          code === "CANDIDATE_CHANGED" ||
          code === "AUTOMATION_SETTINGS_CHANGED" ||
          code === "PRODUCTION_CAPACITY_FULL" ||
          code === "DAILY_SELECTION_LIMIT" ||
          code === "SOURCE_CHANGED" ||
          code === "EVIDENCE_STAGE_UNAVAILABLE" ||
          code === "EVIDENCE_LOCKED" ||
          code === "RESEARCH_STAGE_UNAVAILABLE" ||
          code === "CITATION_STAGE_UNAVAILABLE" ||
          code === "CURRENT_AUDIT_REQUIRED" ||
          code === "STORY_REVISION_CHANGED" ||
          code === "MEDIA_STAGE_UNAVAILABLE" ||
          code === "STAGE_NOT_RUNNING" ||
          code === "STAGE_NOT_QUEUED" ||
          code === "SOURCE_CHANGED" ||
          code === "PRODUCTION_PAUSED" ||
          code === "STAGE_PAUSED" ||
          code === "MEDIA_PACK_NOT_FOUND" ||
          code === "MEDIA_ASSET_IN_USE" ||
          code === "VISUAL_STAGE_UNAVAILABLE" ||
          code === "VISUAL_ALREADY_CREATED" ||
          code === "VISUAL_REVIEW_REQUIRED" ||
          code === "DRAFT_STAGE_UNAVAILABLE" ||
          code === "STORY_REBOUND_NOT_AVAILABLE" ||
          code === "STORY_REVISION_UNCHANGED"
        ? 409
        : code === "FORBIDDEN"
          ? 403
          : code === "QUALITY_GATE" ||
              code === "STATUS_LOCKED" ||
              code === "REASON_REQUIRED" ||
              code === "EMBARGO_ACTIVE" ||
              code === "SLUG_LOCKED" ||
              code === "INVALID_SCHEDULE" ||
              code === "INVALID_STATUS" ||
              code === "INVALID_DEADLINE" ||
              code === "PUBLICATION_NOT_LIVE" ||
              code === "DAILY_BUDGET_REQUIRED" ||
              code === "EVIDENCE_NOT_READY" ||
              code === "PASSAGE_NOT_IN_DOCUMENT" ||
              code === "EDITOR_REVIEW_REQUIRED" ||
              code === "CITATION_FINDINGS_BLOCKING" ||
              code === "MEDIA_NOT_READY" ||
              code === "RESEARCH_NOT_READY" ||
              code === "MEDIA_ASSET_NOT_READY" ||
              code === "MEDIA_ASSET_NOT_APPROVED" ||
              code === "MEDIA_RIGHTS_REQUIRED" ||
              code === "MEDIA_REVIEW_NOTE_REQUIRED" ||
              code === "MEDIA_REVIEW_REQUIRED" ||
              code === "MEDIA_RIGHTS_REQUIRED" ||
              code === "MEDIA_CANDIDATES_UNREVIEWED" ||
              code === "MEDIA_DECISION_NOTE_REQUIRED" ||
              code === "VISUAL_NOT_READY" ||
              code === "VISUAL_RATIONALE_REQUIRED" ||
              code === "VISUAL_CONCEPT_REQUIRED" ||
              code === "VISUAL_REVIEW_NOTE_REQUIRED" ||
              code === "DRAFT_INPUTS_NOT_READY" ||
              code === "DRAFT_STALE_INPUT" ||
              code === "DRAFT_UNSUPPORTED_FACT" ||
              code === "DRAFT_UNREVIEWED_SOURCE" ||
              code === "DRAFT_PACK_NOT_READY" ||
              code === "EDITORIAL_DECISIONS_REQUIRED"
            ? 422
            : code === "PAYLOAD_TOO_LARGE"
              ? 413
              : code === "INVALID_CONTENT_TYPE"
                ? 415
                : 400;
  if (status === 400 && code !== "UNKNOWN" && !/^[A-Z][A-Z0-9_]{2,99}$/.test(code))
    return Response.json({ code: "INVALID_INPUT" }, { status });
  return Response.json({ code }, { status });
}
