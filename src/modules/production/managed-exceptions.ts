import { createHash, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { connectMongoDB } from "@/lib/mongodb";
import type { StaffActor } from "@/modules/newsroom/policy";
import type { ProductionStage } from "./workflow";
import { productionJobSchema, type ProductionJob } from "./workflow";
import { productionStageExecutionSchema, type ProductionStageExecution } from "./execution";
import { listProductionOperationalExceptions } from "./store";

export const managedExceptionStatusSchema = z.enum([
  "open",
  "assigned",
  "investigating",
  "correction_requested",
  "evidence_requested",
  "resolved",
  "reopened",
]);
export type ManagedExceptionStatus = z.infer<typeof managedExceptionStatusSchema>;

const managedExceptionSchema = z.object({
  key: z.string().regex(/^[a-f0-9]{32}$/),
  productionId: z.uuid(),
  stage: z.string(),
  executionId: z.string().optional(),
  kind: z.enum(["failed", "blocked", "stalled", "uncertain"]),
  code: z.string().max(100),
  detail: z.string().max(500),
  status: managedExceptionStatusSchema,
  assigneeId: z.string().max(100).optional(),
  reason: z
    .string()
    .max(500)
    .nullish()
    .transform((value) => value ?? undefined),
  artifactRefs: z.array(z.string().max(300)).max(30).default([]),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  version: z.number().int().positive(),
});
export type ManagedException = z.infer<typeof managedExceptionSchema>;

export const managedExceptionActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), assigneeId: z.string().min(1).max(100) }),
  z.object({ action: z.literal("note"), reason: z.string().trim().min(10).max(500) }),
  z.object({ action: z.literal("request_correction"), reason: z.string().trim().min(10).max(500) }),
  z.object({ action: z.literal("request_evidence"), reason: z.string().trim().min(10).max(500) }),
  z.object({
    action: z.literal("resolve"),
    reason: z.string().trim().min(12).max(500),
    artifactRefs: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  }),
  z.object({ action: z.literal("reopen"), reason: z.string().trim().min(12).max(500) }),
  z.object({
    action: z.literal("retry"),
    reason: z.string().trim().min(10).max(500),
    artifactRefs: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  }),
]);
export type ManagedExceptionAction = z.infer<typeof managedExceptionActionSchema>;

export type ManagedExceptionHistory = {
  id: string;
  exceptionKey: string;
  productionId: string;
  stage: string;
  previousAssigneeId?: string;
  assigneeId?: string;
  actorId: string;
  action: ManagedExceptionAction["action"] | "reassign";
  previousStatus: ManagedExceptionStatus;
  updatedStatus: ManagedExceptionStatus;
  reason?: string;
  artifactRefs: string[];
  at: string;
};

async function collection() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const exceptions = db.collection<ManagedException>("managedProductionExceptions");
  const history = db.collection<ManagedExceptionHistory>("managedProductionExceptionHistory");
  const staff = db.collection<{
    id: string;
    name: string;
    email: string;
    role: StaffActor["role"];
    active: boolean;
  }>("staffUsers");
  const jobs = db.collection<ProductionJob>("storyProductionJobs");
  const executions = db.collection<ProductionStageExecution>("storyProductionExecutions");
  await Promise.all([
    exceptions.createIndex({ key: 1 }, { unique: true }),
    exceptions.createIndex({ productionId: 1, updatedAt: -1 }),
    history.createIndex({ exceptionKey: 1, at: -1 }),
  ]);
  return { exceptions, history, staff, jobs, executions };
}

function canManage(actor: StaffActor): boolean {
  return actor.active && ["super_admin", "editor"].includes(actor.role);
}

export async function listManagedProductionExceptions() {
  const detected = await listProductionOperationalExceptions();
  const { exceptions, history, staff, jobs, executions } = await collection();
  const now = new Date().toISOString();
  for (const item of detected) {
    const stage = item.execution?.stage ?? item.job.stage;
    const source = item.execution?.executionId ?? `${item.job.id}:${stage}:${item.kind}`;
    const key = createHash("sha256").update(`${item.job.id}:${source}`).digest("hex").slice(0, 32);
    const code = item.execution?.errorCode ?? item.job.issue?.code ?? item.kind.toUpperCase();
    const detail =
      item.execution?.detail ?? item.job.issue?.detail ?? "Review the saved stage state.";
    await exceptions.updateOne(
      { key },
      {
        $setOnInsert: {
          key,
          productionId: item.job.id,
          stage,
          executionId: item.execution?.executionId,
          kind: item.kind,
          code,
          detail,
          status: "open",
          artifactRefs: [],
          createdAt: now,
          updatedAt: now,
          version: 1,
        },
      },
      { upsert: true },
    );
  }
  const records = (await exceptions.find({}).sort({ updatedAt: -1 }).limit(100).toArray()).map(
    (record) => managedExceptionSchema.parse(record),
  );
  const [activeStaff, recentHistory, productionRecords, executionRecords] = await Promise.all([
    staff
      .find({ active: true })
      .project<{
        id: string;
        name: string;
        email: string;
        role: StaffActor["role"];
        active: boolean;
      }>({ _id: 0, id: 1, name: 1, email: 1, role: 1, active: 1 })
      .sort({ name: 1 })
      .toArray(),
    history
      .find({ exceptionKey: { $in: records.map((item) => item.key) } })
      .sort({ at: -1 })
      .toArray(),
    jobs.find({ id: { $in: records.map((item) => item.productionId) } }).toArray(),
    executions
      .find({
        executionId: {
          $in: records.flatMap((item) => (item.executionId ? [item.executionId] : [])),
        },
      })
      .toArray(),
  ]);
  const jobById = new Map(
    productionRecords.map((record) => {
      const job = productionJobSchema.parse(record);
      return [job.id, job] as const;
    }),
  );
  const executionById = new Map(
    executionRecords.map((record) => {
      const execution = productionStageExecutionSchema.parse(record);
      return [execution.executionId, execution] as const;
    }),
  );
  const rows = records.flatMap((record) => {
    const source = detected.find((item) => item.job.id === record.productionId);
    const job = source?.job ?? jobById.get(record.productionId);
    if (!job) return [];
    return [
      {
        exception: record,
        job,
        execution:
          source?.execution ??
          (record.executionId ? executionById.get(record.executionId) : undefined),
        history: recentHistory
          .filter((event) => event.exceptionKey === record.key)
          .sort((left, right) => right.at.localeCompare(left.at))
          .slice(0, 8)
          .map(({ _id, ...event }) => event),
      },
    ];
  });
  return {
    records: rows,
    staff: activeStaff,
  };
}

export async function listManagedExceptionsForProduction(productionId: string) {
  const managed = await listManagedProductionExceptions();
  return {
    records: managed.records.filter((item) => item.job.id === productionId),
    staff: managed.staff,
  };
}

export async function applyManagedExceptionAction(input: {
  key: string;
  actor: StaffActor;
  action: ManagedExceptionAction;
}): Promise<ManagedException> {
  if (!canManage(input.actor)) throw new Error("FORBIDDEN");
  const action = managedExceptionActionSchema.parse(input.action);
  const { exceptions, history, staff } = await collection();
  const session = await mongoose.startSession();
  let saved: ManagedException | undefined;
  try {
    await session.withTransaction(async () => {
      const currentRecord = await exceptions.findOne({ key: input.key }, { session });
      if (!currentRecord) throw new Error("EXCEPTION_NOT_FOUND");
      const current = managedExceptionSchema.parse(currentRecord);
      const now = new Date().toISOString();
      let status = current.status;
      let assigneeId = current.assigneeId;
      let reason = current.reason;
      let artifactRefs = current.artifactRefs;
      if (action.action === "assign") {
        const assignee = await staff.findOne(
          { id: action.assigneeId, active: true },
          { session, projection: { id: 1 } },
        );
        if (!assignee) throw new Error("ASSIGNEE_UNAVAILABLE");
        status = "assigned";
        assigneeId = action.assigneeId;
      } else if (action.action === "note") {
        status =
          current.status === "open" || current.status === "reopened"
            ? "investigating"
            : current.status;
        reason = action.reason;
      } else if (action.action === "request_correction") {
        status = "correction_requested";
        reason = action.reason;
      } else if (action.action === "request_evidence") {
        status = "evidence_requested";
        reason = action.reason;
      } else if (action.action === "resolve") {
        status = "resolved";
        reason = action.reason;
        artifactRefs = action.artifactRefs;
      } else if (action.action === "reopen") {
        if (current.status !== "resolved") throw new Error("EXCEPTION_NOT_RESOLVED");
        status = "reopened";
        reason = action.reason;
      } else {
        if (current.status === "resolved") throw new Error("EXCEPTION_NOT_OPEN");
        status = "investigating";
        reason = action.reason;
        artifactRefs = action.artifactRefs;
      }
      const next = managedExceptionSchema.parse({
        ...current,
        assigneeId,
        status,
        reason,
        artifactRefs,
        updatedAt: now,
        version: current.version + 1,
      });
      const result = await exceptions.replaceOne(
        { key: current.key, version: current.version },
        next,
        { session, ignoreUndefined: true },
      );
      if (!result.matchedCount) throw new Error("EXCEPTION_VERSION_CONFLICT");
      const event: ManagedExceptionHistory = {
        id: randomUUID(),
        exceptionKey: current.key,
        productionId: current.productionId,
        stage: current.stage,
        previousAssigneeId: current.assigneeId,
        assigneeId,
        actorId: input.actor.id,
        action:
          action.action === "assign" && current.assigneeId && current.assigneeId !== assigneeId
            ? "reassign"
            : action.action,
        previousStatus: current.status,
        updatedStatus: status,
        reason: "reason" in action ? action.reason : undefined,
        artifactRefs: "artifactRefs" in action ? action.artifactRefs : [],
        at: now,
      };
      await history.insertOne(event, { session });
      saved = next;
    });
  } finally {
    await session.endSession();
  }
  if (!saved) throw new Error("EXCEPTION_UPDATE_FAILED");
  return saved;
}

export async function getManagedExceptionHistory(key: string) {
  const { history } = await collection();
  return history.find({ exceptionKey: key }).sort({ at: 1 }).toArray();
}

export async function getManagedException(key: string): Promise<ManagedException | null> {
  const record = await (await collection()).exceptions.findOne({ key });
  return record ? managedExceptionSchema.parse(record) : null;
}

export async function retryManagedStage(input: {
  key: string;
  actor: StaffActor;
  reason: string;
  artifactRefs?: string[];
}): Promise<ManagedException> {
  if (!canManage(input.actor)) throw new Error("FORBIDDEN");
  const parsed = managedExceptionActionSchema.parse({
    action: "retry",
    reason: input.reason,
    artifactRefs: input.artifactRefs ?? [],
  });
  const { exceptions } = await collection();
  const current = await exceptions.findOne({ key: input.key });
  if (!current) throw new Error("EXCEPTION_NOT_FOUND");
  const record = managedExceptionSchema.parse(current);
  if (record.status === "resolved") throw new Error("EXCEPTION_NOT_OPEN");
  const operation = await import("./retry-operation").then((module) => module.retryProductionStage);
  await operation({
    productionId: record.productionId,
    stage: record.stage as ProductionStage,
    executionId: record.executionId,
    actor: input.actor,
  });
  return applyManagedExceptionAction({ key: input.key, actor: input.actor, action: parsed });
}
