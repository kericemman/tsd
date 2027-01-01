import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listEntities } from "@/modules/collector/entities";
import { EntityForm, VerifyEntity } from "@/components/entity-controls";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entities", robots: { index: false, follow: false } };
export default async function EntitiesPage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const entities = await listEntities();
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="REFERENCE"
        title="People and organisations"
        description="Keep names, aliases and official links consistent across coverage. Check each suggestion before marking it verified."
      />
      <div className="desk-section-head">
        <div>
          <h2>Reference list</h2>
          <p>Open an entry to inspect its sources or verify it.</p>
        </div>
      </div>
      {entities.length ? (
        <div className="desk-list">
          {entities.map((entity) => (
            <article className="desk-item" key={entity.id}>
              <div className="desk-item-head">
                <h2>{entity.name}</h2>
                <span className="desk-status" data-state={entity.status}>
                  {entity.status}
                </span>
              </div>
              <div className="desk-meta">
                <span>{entity.kind.replaceAll("_", " ")}</span>
                {entity.aliases.length > 0 && <span>Also: {entity.aliases.join(", ")}</span>}
              </div>
              <details className="desk-disclosure">
                <summary>Sources and review</summary>
                <p>
                  <a href={entity.provenanceUrl} target="_blank" rel="noopener noreferrer">
                    Supporting source ↗
                  </a>
                  {entity.officialUrl && (
                    <>
                      {" "}
                      ·{" "}
                      <a href={entity.officialUrl} target="_blank" rel="noopener noreferrer">
                        Official website ↗
                      </a>
                    </>
                  )}
                </p>
                {entity.notes && <p>{entity.notes}</p>}
                {entity.status === "proposed" && ["super_admin", "editor"].includes(actor.role) && (
                  <VerifyEntity id={entity.id} />
                )}
              </details>
            </article>
          ))}
        </div>
      ) : (
        <DeskEmpty
          title="No entries yet"
          detail="Add a person or organisation below when consistent naming will help future stories."
        />
      )}
      <details className="desk-form-disclosure">
        <summary>Add a person or organisation</summary>
        <EntityForm />
      </details>
    </main>
  );
}
