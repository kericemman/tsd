import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { collectorOperations } from "@/modules/collector/operations";
import { CollectorRetry } from "@/components/collector-retry";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Collector health",
  robots: { index: false, follow: false },
};
export default async function CollectorPage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const operations = await collectorOperations().catch(() => null);
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="OPERATIONS"
        title="Collection status"
        description="Check whether source collection needs attention. Retry a failed task after its cause is fixed."
      />
      {!operations ? (
        <div className="desk-empty" role="alert">
          <strong>Collector status unavailable</strong>
          <p>Check that Redis and the worker are running, then refresh this page.</p>
        </div>
      ) : (
        <>
          <div className="desk-section-head">
            <div>
              <h2>Needs attention</h2>
              <p>Only failed tasks need action here.</p>
            </div>
          </div>
          {operations.failed.length ? (
            <div className="desk-list">
              {operations.failed.map((job) => (
                <article className="desk-item" key={`${job.queue}:${job.id}`}>
                  <div className="desk-item-head">
                    <h2>{job.name.replaceAll("-", " ")}</h2>
                    <span className="desk-status" data-state="failed">
                      Failed
                    </span>
                  </div>
                  <p>{job.failedReason}</p>
                  <div className="desk-meta">
                    <span>{job.queue}</span>
                    <span>{job.attemptsMade} attempts</span>
                    <span>
                      {new Date(job.timestamp).toLocaleString("en-KE", {
                        timeZone: "Africa/Nairobi",
                      })}
                    </span>
                  </div>
                  {["super_admin", "editor"].includes(actor.role) && (
                    <div className="desk-item-actions">
                      <CollectorRetry queue={job.queue} id={job.id} />
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <DeskEmpty
              title="No failed tasks"
              detail="The collector has no retained failures that need review."
            />
          )}
          <details className="desk-form-disclosure">
            <summary>Queue details</summary>
            <div className="newsroom-table-wrap">
              <table className="newsroom-table">
                <thead>
                  <tr>
                    <th>Queue</th>
                    <th>Waiting</th>
                    <th>Running</th>
                    <th>Delayed</th>
                    <th>Failed</th>
                  </tr>
                </thead>
                <tbody>
                  {operations.health.map((item) => (
                    <tr key={item.queue}>
                      <td>{item.queue.replaceAll("-", " ")}</td>
                      <td>{item.waiting}</td>
                      <td>{item.active}</td>
                      <td>{item.delayed}</td>
                      <td>{item.failed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </main>
  );
}
