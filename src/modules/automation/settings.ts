import { z } from "zod";

const region = z.enum(["Kenya", "East Africa", "Africa", "Global"]);
const authority = z.enum(["primary", "trusted_secondary", "specialist_secondary"]);

export const automationSettingsSchema = z.object({
  automationEnabled: z.boolean(),
  globalPaused: z.boolean(),
  sourceMonitoringEnabled: z.boolean(),
  automaticCandidateSelectionEnabled: z.boolean(),
  automaticProductionJobCreationEnabled: z.boolean(),
  automaticEvidencePreparationEnabled: z.literal(false),
  paidAiExecutionEnabled: z.boolean(),
  dailyAiBudgetCents: z.number().int().min(0).max(100).default(0),
  /** "total" never resets. "daily" resets at midnight in Nairobi and is an owner choice. */
  aiBudgetPeriod: z.enum(["total", "daily"]).default("total"),
  scheduleHours: z.number().int().min(1).max(24).default(2),
  maxRunsPerDay: z.number().int().min(1).max(24).default(12),
  deliveryPreference: z.enum(["newsroom", "newsroom_email"]).default("newsroom"),
  manualReviewRequired: z.literal(true),
  exceptionEscalationRequired: z.literal(true),
  maxAutomaticallySelectedPerDay: z.number().int().min(0).max(10),
  maxActiveProductionJobs: z.number().int().min(1).max(100),
  maxProductionConcurrency: z.number().int().min(1).max(10),
  minimumCandidatePriority: z.number().int().min(0).max(100),
  eligibleRegions: z.array(region).min(1).max(4),
  eligibleTopics: z.array(z.string().trim().min(2).max(80)).max(40),
  maximumCandidateAgeHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90),
  minimumSourceAuthority: authority,
  minimumDistinctSources: z.number().int().min(1).max(10),
  excludeExistingProduction: z.literal(true),
  excludePublishedRelatedStories: z.literal(true),
});

export type AutomationSettingsValues = z.infer<typeof automationSettingsSchema>;

export const defaultAutomationSettings: AutomationSettingsValues = {
  automationEnabled: false,
  globalPaused: true,
  sourceMonitoringEnabled: true,
  automaticCandidateSelectionEnabled: false,
  automaticProductionJobCreationEnabled: false,
  automaticEvidencePreparationEnabled: false,
  paidAiExecutionEnabled: false,
  dailyAiBudgetCents: 0,
  aiBudgetPeriod: "total",
  scheduleHours: 2,
  maxRunsPerDay: 12,
  deliveryPreference: "newsroom",
  manualReviewRequired: true,
  exceptionEscalationRequired: true,
  maxAutomaticallySelectedPerDay: 5,
  maxActiveProductionJobs: 10,
  maxProductionConcurrency: 1,
  minimumCandidatePriority: 75,
  eligibleRegions: ["Kenya", "East Africa", "Africa", "Global"],
  eligibleTopics: [],
  maximumCandidateAgeHours: 24 * 7,
  minimumSourceAuthority: "trusted_secondary",
  minimumDistinctSources: 1,
  excludeExistingProduction: true,
  excludePublishedRelatedStories: true,
};

export const automationSettingsRecordSchema = automationSettingsSchema.extend({
  id: z.literal("global"),
  version: z.number().int().positive(),
  updatedAt: z.iso.datetime({ offset: true }),
  updatedBy: z.string().min(1).max(100),
});

export type AutomationSettingsRecord = z.infer<typeof automationSettingsRecordSchema>;

export const automationSettingsUpdateSchema = z.object({
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(8).max(300),
  values: automationSettingsSchema,
});

export type AutomationSettingsAudit = {
  id: string;
  actorId: string;
  at: string;
  reason: string;
  previous: AutomationSettingsValues;
  next: AutomationSettingsValues;
  changedFields: (keyof AutomationSettingsValues)[];
  version: number;
};
