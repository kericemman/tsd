/** What a newsroom error code means, in words the person pressing the button can act on. */
const messages: Record<string, string> = {
  UNAUTHORIZED: "You are signed out. Sign in again, then try once more.",
  BAD_ORIGIN: "This page is out of date. Reload it and try again.",
  FORBIDDEN: "Your account is not allowed to do this.",
  NOT_FOUND: "This is no longer here. Reload the page.",
  NOT_FOUND_OR_EXPIRED: "This link has expired or was already used.",
  PAYLOAD_TOO_LARGE: "This is too large to save.",
  REVISION_CONFLICT:
    "This story changed after you opened it. Reload the page to see the new version.",
  VERSION_CONFLICT: "This was changed somewhere else. Reload the page, then try again.",
  AUTOMATION_SETTINGS_CHANGED:
    "The settings changed somewhere else. Reload the page, then try again.",
  CANDIDATE_CHANGED: "This topic was changed somewhere else. Reload the page, then try again.",
  SOURCE_CHANGED: "A source changed. Look at it again before you continue.",
  STORY_REVISION_CHANGED: "The story changed. Reload the page, then try again.",
  QUALITY_GATE: "This story still has something to fix. Open it in the editor to see what.",
  STATUS_LOCKED: "This story has already moved to another step. Reload the page.",
  INVALID_STATUS: "This cannot be done at this step. Reload the page.",
  REASON_REQUIRED: "Write a short reason first.",
  SLUG_LOCKED: "The web address cannot change after publishing.",
  INVALID_SCHEDULE: "Choose a day and time in the future.",
  INVALID_DEADLINE: "The deadline must be a day in the future.",
  EMBARGO_ACTIVE: "This story cannot be published before its set time.",
  PUBLICATION_NOT_LIVE: "Publishing is switched off on this site, so nothing was published.",
  NOT_READY: "This story is not ready.",
  CANDIDATE_UNAVAILABLE: "This topic can no longer be used.",
  CLUSTER_MISMATCH: "This topic moved to another group. Reload the page.",
  SOURCE_NOT_ACTIVE: "Its news source is paused. Turn the source on first.",
  QUEUE_UNAVAILABLE: "The background worker is not answering. Check that Redis and the worker run.",
  QUEUE_SUBMISSION_FAILED:
    "The background worker is not answering. Check that Redis and the worker run.",
  AI_BUDGET_EXCEEDED: "Today's AI limit is used up. Try again tomorrow.",
  AI_MONETARY_BUDGET_EXCEEDED: "The AI spending limit is used up.",
  AI_MONETARY_BUDGET_REQUIRED: "Set an AI spending limit first.",
  AI_MODEL_PRICE_UNVERIFIED: "The AI model has no known price, so it is blocked.",
  AI_UNAVAILABLE: "The AI service is not available right now.",
  AUTOMATION_PAUSED: "Automation is paused. Turn it on first.",
  PRODUCTION_PAUSED: "This story is paused. Continue it first.",
  STAGE_PAUSED: "This step is paused. Continue it first.",
  STAGE_NOT_QUEUED: "This step has already started. Reload the page.",
  STAGE_NOT_RUNNING: "This step is not running. Reload the page.",
  PRODUCTION_CAPACITY_FULL: "Too many stories are in preparation. Finish or stop one first.",
  EVIDENCE_STAGE_UNAVAILABLE: "This step is finished, so it can no longer be changed.",
  EVIDENCE_LOCKED: "This step is finished, so it can no longer be changed.",
  EVIDENCE_NOT_READY: "Finish the points under “Ready for research?” first.",
  PASSAGE_NOT_IN_DOCUMENT: "Copy the exact words from the saved source.",
  DOCUMENT_IN_USE: "Something still uses this source. Remove those links first.",
  CURRENT_AUDIT_REQUIRED: "Check the sources for this version first.",
  CITATION_FINDINGS_BLOCKING: "The source check found something to fix first.",
  EDITORIAL_ISSUES_BLOCKING: "There are still points to fix first.",
  EDITORIAL_DECISIONS_REQUIRED: "Decide on every warning first.",
  RESEARCH_NOT_READY: "The research must be finished first.",
  MEDIA_STAGE_UNAVAILABLE: "This step is finished. Reload the page.",
  MEDIA_NOT_READY: "Check the pictures, or write why none fits.",
  MEDIA_REVIEW_REQUIRED: "An editor or the owner must finish this step.",
  MEDIA_RIGHTS_REQUIRED: "Write the credit and why we may use the picture.",
  MEDIA_REVIEW_NOTE_REQUIRED: "Write what you checked, in at least 10 letters.",
  MEDIA_ASSET_NOT_APPROVED: "Confirm that we may use the picture first.",
  MEDIA_ASSET_IN_USE: "A story uses this picture, so it cannot be archived.",
  MEDIA_LIBRARY_UNAVAILABLE: "The pictures could not be loaded.",
  MEDIA_UPLOAD_FAILED: "The picture could not be stored. Check the picture storage settings.",
  MEDIA_SIZE_LIMIT: "The picture file is too large.",
  MEDIA_DIMENSION_LIMIT: "The picture is too wide or too tall.",
  MEDIA_FILE_REQUIRED: "Choose a picture first.",
  UNSUPPORTED_MEDIA_TYPE: "Use a JPEG, PNG or WebP picture.",
  INVALID_MEDIA_METADATA: "Check the picture details, then try again.",
  INVALID_SETTINGS: "One of the values is outside its limits. Check the numbers.",
  INVALID_FILTER: "Check what you are searching for.",
};

/** Field names as they are written next to the boxes. */
const fieldNames: Record<string, string> = {
  slug: "web address",
  standfirst: "summary",
  document: "story text",
  sourceUrl: "link",
  url: "web address",
  officialUrl: "official page",
  provenanceUrl: "provenance link",
  deadlineAt: "deadline",
  intervalMinutes: "minutes between checks",
};

export function actionMessage(
  code: string | undefined,
  status: number,
  own: Record<string, string> = {},
  fields: string[] = [],
): string {
  const known = code && (own[code] ?? messages[code]);
  if (known) return known;
  if (code === "INVALID_INPUT") {
    const names = [
      ...new Set(
        fields.filter((field) => field !== "$").map((field) => fieldNames[field] ?? field),
      ),
    ].slice(0, 4);
    return names.length
      ? `Check these fields: ${names.join(", ")}.`
      : "Check what you filled in, then try again.";
  }
  if (status === 401) return messages.UNAUTHORIZED;
  // The code stays visible, so a problem nobody foresaw can still be traced.
  return `That did not work. Try again shortly.${code ? ` (${code})` : ""}`;
}
