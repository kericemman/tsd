import type { ProductionStage } from "./workflow";
import {
  claimStageExecutionLease,
  heartbeatStageExecutionLease,
  releaseStageExecutionLease,
} from "./store";

const heartbeatIntervalMs = 20_000;

export async function withStageExecutionLease<T>(input: {
  productionId: string;
  stage: ProductionStage;
  attempt: number;
  recoveryAuthorizationId?: string;
  work: (lease: { ownerToken: string; assertOwned: () => Promise<void> }) => Promise<T>;
}): Promise<T> {
  const ownerToken = await claimStageExecutionLease({
    productionId: input.productionId,
    stage: input.stage,
    attempt: input.attempt,
    recoveryAuthorizationId: input.recoveryAuthorizationId,
  });
  if (!ownerToken) throw new Error("EXECUTION_LEASE_UNAVAILABLE");
  let leaseLost = false;
  let heartbeatPending = false;
  const refresh = async () => {
    if (leaseLost) throw new Error("EXECUTION_LEASE_LOST");
    const renewed = await heartbeatStageExecutionLease({ ...input, ownerToken });
    if (!renewed) {
      leaseLost = true;
      throw new Error("EXECUTION_LEASE_LOST");
    }
  };
  const timer = setInterval(() => {
    if (heartbeatPending || leaseLost) return;
    heartbeatPending = true;
    void refresh()
      .catch(() => {
        leaseLost = true;
      })
      .finally(() => {
        heartbeatPending = false;
      });
  }, heartbeatIntervalMs);
  timer.unref();
  try {
    return await input.work({ ownerToken, assertOwned: refresh });
  } finally {
    clearInterval(timer);
    await releaseStageExecutionLease({ ...input, ownerToken }).catch(() => false);
  }
}
