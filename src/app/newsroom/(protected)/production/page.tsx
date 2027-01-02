import Link from "next/link";
import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listRecentProductionJobs } from "@/modules/production/store";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";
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
    <main className="newsroom-shell desk-page">
      <DeskHeader
        title="Stories in preparation"
        description="Stories you started from a topic. Open one to continue with its next step."
        actions={<Link href="/newsroom/incoming">Choose a topic</Link>}
      />
      <section
        className="production-operations-exceptions"
        aria-labelledby="production-exceptions-title"
      >
        <h2 id="production-exceptions-title">
          Needs attention{openExceptions.length ? ` (${openExceptions.length})` : ""}
        </h2>
        <ManagedExceptionDesk
          rows={exceptions.records}
          staff={exceptions.staff}
          canManage={["super_admin", "editor"].includes(actor.role)}
        />
      </section>
      <section aria-labelledby="jobs-heading">
        <h2 id="jobs-heading">In progress{jobs.length ? ` (${jobs.length})` : ""}</h2>
        {jobs.length ? (
          <div className="nr-table-scroll">
            <table className="nr-table">
              <thead>
                <tr>
                  <th>Story</th>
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
                      <span className="nr-status">{job.state.replaceAll("_", " ")}</span>
                    </td>
                    <td>
                      {new Intl.DateTimeFormat("en-KE", {
                        dateStyle: "medium",
                        timeZone: "Africa/Nairobi",
                      }).format(new Date(job.updatedAt))}
                    </td>
                    <td>
                      <Link href={`/newsroom/production/${job.id}`}>Open</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <DeskEmpty title="No stories in preparation" detail="Choose a topic to start a story." />
        )}
      </section>
    </main>
  );
}
