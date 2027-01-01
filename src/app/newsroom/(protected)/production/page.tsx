import Link from "next/link";
import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listRecentProductionJobs } from "@/modules/production/store";
import { DeskHeader } from "@/components/newsroom-desk";
import { ManagedExceptionDesk } from "@/components/managed-exception-desk";
import { listManagedProductionExceptions } from "@/modules/production/managed-exceptions";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Production",
  robots: { index: false, follow: false },
};

export default async function ProductionPage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const [jobs, exceptions] = await Promise.all([
    listRecentProductionJobs(),
    listManagedProductionExceptions(),
  ]);
  const openExceptions = exceptions.records.filter((item) => item.exception.status !== "resolved");
  return (
    <main className="newsroom-shell desk-page studio-production-page">
      <DeskHeader
        label="EDITORIAL WORKFLOW"
        title="Stories in preparation"
        description="Continue a selected story from its current step. Each step keeps the source record and editor decisions together."
        actions={<Link href="/newsroom/incoming">Choose a lead →</Link>}
      />
      <section
        className="production-operations-exceptions"
        aria-labelledby="production-exceptions-title"
      >
        <div className="studio-panel-head">
          <div>
            <p className="eyebrow">RECOVERY DESK</p>
            <h2 id="production-exceptions-title">Work needing attention</h2>
          </div>
          <span>{openExceptions.length} open</span>
        </div>
        <ManagedExceptionDesk
          rows={exceptions.records}
          staff={exceptions.staff}
          canManage={["super_admin", "editor"].includes(actor.role)}
        />
      </section>
      <section className="studio-articles" aria-labelledby="jobs-heading">
        <div className="studio-panel-head studio-articles-head">
          <div>
            <h2 id="jobs-heading">Active story work</h2>
          </div>
          <span>{jobs.length} shown</span>
        </div>
        {jobs.length ? (
          <div className="studio-table-scroll">
            <table className="studio-article-table">
              <thead>
                <tr>
                  <th>Story lead</th>
                  <th>Current step</th>
                  <th>Progress</th>
                  <th>Last changed</th>
                  <th>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <Link href={`/newsroom/production/${job.id}`}>
                        {job.sourceSnapshots[0]?.title ?? "Selected lead"}
                      </Link>
                    </td>
                    <td>{job.stage.replaceAll("_", " ")}</td>
                    <td>
                      <span className={`studio-status studio-status-${job.state}`}>
                        {job.state.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td>
                      {new Intl.DateTimeFormat("en-KE", {
                        dateStyle: "medium",
                        timeZone: "Africa/Nairobi",
                      }).format(new Date(job.updatedAt))}
                    </td>
                    <td>
                      <Link href={`/newsroom/production/${job.id}`}>Open →</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="studio-table-empty">
            <strong>No production jobs yet</strong>
            <p>Select a lead from Incoming to begin preparation.</p>
          </div>
        )}
      </section>
    </main>
  );
}
