import { z } from "zod";

const recoveryStatusSchema = z.enum([
  "authorized",
  "queued",
  "consumed",
  "revoked",
  "expired",
  "failed",
]);

export const researchRecoveryAuthorizationSchema = z.object({
  id: z.uuid(),
  productionId: z.uuid(),
  stage: z.literal("research"),
  evidenceRevision: z.number().int().positive(),
  evidenceHash: z.string().regex(/^[a-f0-9]{64}$/),
  authorizedBy: z.uuid(),
  reason: z.string().trim().min(12).max(500),
  createdAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  status: recoveryStatusSchema,
  executionId: z.string().min(32).max(64).optional(),
  attempt: z.number().int().positive().optional(),
  queueName: z.string().max(100).optional(),
  queueJobId: z.string().max(200).optional(),
  queuedAt: z.iso.datetime({ offset: true }).optional(),
  queuedBy: z.uuid().optional(),
  consumedAt: z.iso.datetime({ offset: true }).optional(),
  revokedAt: z.iso.datetime({ offset: true }).optional(),
  revokedBy: z.uuid().optional(),
  version: z.number().int().positive(),
});
export type ResearchRecoveryAuthorization = z.infer<typeof researchRecoveryAuthorizationSchema>;

export const researchRecoveryEventSchema = z.object({
  id: z.uuid(),
  authorizationId: z.uuid(),
  productionId: z.uuid(),
  action: z.enum(["authorized", "queued", "consumed", "revoked", "expired", "failed"]),
  actorId: z.string().min(1).max(100),
  reason: z.string().trim().min(1).max(500),
  executionId: z.string().min(32).max(64).optional(),
  at: z.iso.datetime({ offset: true }),
});
export type ResearchRecoveryEvent = z.infer<typeof researchRecoveryEventSchema>;
