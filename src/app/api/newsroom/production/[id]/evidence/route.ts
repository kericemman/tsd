import { z } from "zod";
import { readJson, newsroomError, staffMutation } from "@/modules/newsroom/http";
import {
  beginEvidencePack,
  completeEvidencePack,
  updateEvidencePack,
} from "@/modules/production/evidence-store";

const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add_document"),
    url: z.url(),
    title: z.string().min(1),
    publisher: z.string().min(1),
    authority: z.enum(["primary", "trusted_secondary", "specialist_secondary"]),
    excerpt: z.string().min(1),
    locator: z.string().min(1),
  }),
  z.object({ type: z.literal("add_claim"), text: z.string().min(1), important: z.boolean() }),
  z.object({ type: z.literal("remove_claim"), claimId: z.uuid() }),
  z.object({
    type: z.literal("link_claim"),
    claimId: z.uuid(),
    documentId: z.uuid(),
    relation: z.enum(["supports", "contradicts", "context"]),
    passage: z.string().min(1),
    locator: z.string().min(1),
  }),
  z.object({
    type: z.literal("add_timeline"),
    at: z.iso.datetime({ offset: true }),
    precision: z.enum(["exact", "day", "approximate"]),
    description: z.string().min(1),
    documentIds: z.array(z.uuid()).min(1),
  }),
  z.object({ type: z.literal("unlink_claim"), claimId: z.uuid(), evidenceId: z.uuid() }),
  z.object({ type: z.literal("remove_timeline"), timelineId: z.uuid() }),
  z.object({
    type: z.literal("add_relationship"),
    firstDocumentId: z.uuid(),
    secondDocumentId: z.uuid(),
    relation: z.enum(["independent", "same_origin", "derivative", "unknown"]),
    basis: z.string().min(1),
  }),
  z.object({ type: z.literal("remove_relationship"), relationshipId: z.uuid() }),
  z.object({ type: z.literal("remove_document"), documentId: z.uuid() }),
]);
const requestSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("begin") }),
  z.object({
    operation: z.literal("update"),
    expectedVersion: z.number().int(),
    action: actionSchema,
  }),
  z.object({ operation: z.literal("complete"), expectedVersion: z.number().int() }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const jobId = (await params).id;
    const body = requestSchema.parse(await readJson(request));
    const pack =
      body.operation === "begin"
        ? await beginEvidencePack(jobId, auth.actor)
        : body.operation === "complete"
          ? await completeEvidencePack({
              jobId,
              expectedVersion: body.expectedVersion,
              actor: auth.actor,
            })
          : await updateEvidencePack({
              jobId,
              expectedVersion: body.expectedVersion,
              action: body.action,
              actor: auth.actor,
            });
    return Response.json(
      { id: pack.id, version: pack.version, status: pack.status },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json({ code: "INVALID_INPUT" }, { status: 400 });
    return newsroomError(error);
  }
}
