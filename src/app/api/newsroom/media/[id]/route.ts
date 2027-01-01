import { z } from "zod";
import { currentStaff } from "@/modules/newsroom/auth";
import { canEdit } from "@/modules/newsroom/policy";
import { staffMutation } from "@/modules/newsroom/http";
import {
  archiveMediaAsset,
  getMediaAsset,
  reviewMediaAsset,
  updateMediaDetails,
} from "@/modules/media/store";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  type: z.literal("details"),
  alt: z.string().trim().max(500),
  caption: z.string().trim().max(500).optional(),
  sourceUrl: z.string().url().max(2000).optional().or(z.literal("")),
  creator: z.string().trim().max(160).optional(),
  copyrightOwner: z.string().trim().max(200).optional(),
  credit: z.string().trim().max(300).optional(),
  licence: z.string().trim().max(200).optional(),
  usageRestrictions: z.string().trim().max(1000).optional(),
  storyId: z.string().uuid().optional(),
});

const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("review"),
    approved: z.boolean(),
    note: z.string().trim().min(10).max(1000),
  }),
  z.object({ type: z.literal("archive") }),
]);

function responseAsset(asset: Awaited<ReturnType<typeof getMediaAsset>>) {
  if (!asset) return null;
  const { bucket, objectKey, originalObjectKey, optimizedObjectKey, publicObjectKey, ...safe } =
    asset;
  return { ...safe, previewUrl: `/api/newsroom/media/${asset.id}/preview` };
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (!canEdit(auth.actor.role)) return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    const input = patchSchema.parse(await request.json());
    if (input.sourceUrl && new URL(input.sourceUrl).protocol !== "https:")
      return Response.json({ code: "HTTPS_SOURCE_REQUIRED" }, { status: 400 });
    const { type: _type, ...details } = input;
    const asset = await updateMediaDetails((await params).id, {
      ...details,
      sourceUrl: details.sourceUrl || undefined,
    });
    return Response.json(
      { asset: responseAsset(asset) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const code = error instanceof Error ? error.message : "MEDIA_UPDATE_FAILED";
    return Response.json(
      { code: code === "NOT_FOUND" ? code : "MEDIA_UPDATE_FAILED" },
      { status: code === "NOT_FOUND" ? 404 : 400 },
    );
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  try {
    const action = actionSchema.parse(await request.json());
    const id = (await params).id;
    if (action.type === "archive") {
      if (!canEdit(auth.actor.role)) return Response.json({ code: "FORBIDDEN" }, { status: 403 });
      await archiveMediaAsset(id);
      return Response.json({ archived: true }, { headers: { "Cache-Control": "no-store" } });
    }
    if (!(["super_admin", "editor"] as string[]).includes(auth.actor.role))
      return Response.json({ code: "FORBIDDEN" }, { status: 403 });
    const asset = await reviewMediaAsset(id, {
      approved: action.approved,
      note: action.note,
      reviewedBy: auth.actor.id,
    });
    return Response.json(
      { asset: responseAsset(asset) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const code = error instanceof Error ? error.message : "MEDIA_ACTION_FAILED";
    const known = [
      "NOT_FOUND",
      "MEDIA_ASSET_IN_USE",
      "MEDIA_NOT_READY",
      "MEDIA_RIGHTS_REQUIRED",
      "MEDIA_REVIEW_NOTE_REQUIRED",
      "VERSION_CONFLICT",
    ];
    return Response.json(
      { code: known.includes(code) ? code : "INVALID_MEDIA_ACTION" },
      { status: code === "NOT_FOUND" ? 404 : code === "FORBIDDEN" ? 403 : 400 },
    );
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor?.active) return Response.json({ code: "UNAUTHORIZED" }, { status: 401 });
  const asset = await getMediaAsset((await params).id).catch(() => null);
  if (!asset) return Response.json({ code: "NOT_FOUND" }, { status: 404 });
  return Response.json(
    { asset: responseAsset(asset) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
