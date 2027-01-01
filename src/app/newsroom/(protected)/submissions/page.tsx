import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listSubmissions } from "@/modules/newsroom/submission";
import { SubmissionActions } from "@/components/submission-actions";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Submissions",
  robots: { index: false, follow: false },
};
export default async function SubmissionsPage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const submissions = await listSubmissions();
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="READER INPUT"
        title="Submissions"
        description="Review tips sent to Tech Stories Daily. Treat every submission as a lead until independently checked."
      />
      <div className="desk-section-head">
        <div>
          <h2>Received tips</h2>
          <p>Open a tip to see contacts, links and handling actions.</p>
        </div>
      </div>
      {submissions.length ? (
        <div className="desk-list">
          {submissions.map((item) => (
            <article className="desk-item" key={item.id}>
              <div className="desk-item-head">
                <h2>{item.headline}</h2>
                <span className="desk-status" data-state={item.status}>
                  {item.status.replaceAll("_", " ")}
                </span>
              </div>
              <p>{item.description}</p>
              <div className="desk-meta">
                <span>{item.storyType.replaceAll("_", " ")}</span>
                <span>
                  From {item.name}
                  {item.organization && `, ${item.organization}`}
                </span>
                {item.embargoAt && (
                  <span>
                    Embargo{" "}
                    {new Date(item.embargoAt).toLocaleString("en-KE", {
                      timeZone: "Africa/Nairobi",
                    })}
                  </span>
                )}
              </div>
              <details className="desk-disclosure">
                <summary>Contact, links and actions</summary>
                <p>
                  <a href={`mailto:${item.email}`}>{item.email}</a>
                </p>
                {item.supportingUrls.length > 0 && (
                  <ul>
                    {item.supportingUrls.map((url) => (
                      <li key={url}>
                        <a href={url} target="_blank" rel="noopener noreferrer">
                          {url}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {item.notes && <p>{item.notes}</p>}
                {["super_admin", "editor"].includes(actor.role) && (
                  <SubmissionActions id={item.id} status={item.status} />
                )}
              </details>
            </article>
          ))}
        </div>
      ) : (
        <DeskEmpty
          title="No submissions received"
          detail="New tips from the public will appear here for editorial review."
        />
      )}
    </main>
  );
}
