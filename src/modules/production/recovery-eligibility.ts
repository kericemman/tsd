type ResearchExecutionEvidence = {
  status: string;
  executionClass?: string;
  providerStartedAt?: string;
  providerRequestId?: string;
  errorCode?: string;
};

// A second exceptional authorization is permitted only after a recorded,
// completed validation failure. Unknown provider outcomes remain blocked.
export function assertResearchHistoryEligible(executions: ResearchExecutionEvidence[]): void {
  const recoveries = executions.filter(
    (execution) => execution.executionClass === "authorized_recovery",
  );
  if (recoveries.length >= 2) throw new Error("RECOVERY_ALREADY_USED");
  if (
    executions.some((execution) => {
      const providerObserved = Boolean(execution.providerStartedAt || execution.providerRequestId);
      const knownValidationFailure =
        execution.status === "failed" || execution.status === "uncertain";
      return (
        (providerObserved || execution.status === "uncertain") &&
        !(
          knownValidationFailure &&
          execution.providerRequestId &&
          execution.errorCode === "INVALID_MODEL_OUTPUT"
        )
      );
    })
  )
    throw new Error("RECOVERY_PROVIDER_OUTCOME_UNCERTAIN");
  if (
    recoveries.some(
      (execution) => !execution.providerRequestId || execution.errorCode !== "INVALID_MODEL_OUTPUT",
    )
  )
    throw new Error("RECOVERY_ALREADY_USED");
}
