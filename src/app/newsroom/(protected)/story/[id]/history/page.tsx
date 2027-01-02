import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { getNewsroomStory, listStoryHistory } from "@/modules/newsroom/store";
import { revisionChanges } from "@/modules/newsroom/revisions";
import { storyBlocks } from "@/modules/newsroom/story";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Story history",
  robots: { index: false, follow: false },
};

export default async function HistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  const { id } = await params;
  const story = await getNewsroomStory(id);
  if (!story) notFound();
  const history = await listStoryHistory(id);
  const revisions = [...history.revisions].reverse();
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        title={story.headline}
        description="See what changed in each saved version."
        actions={<Link href={`/newsroom/story/${id}`}>Back to editor</Link>}
      />
      {!revisions.length && (
        <DeskEmpty
          title="No saved versions yet"
          detail="They appear here after you save the story."
        />
      )}
      <ol className="desk-list">
        {revisions.map((item, index) => (
          <li className="desk-item" key={item.revision}>
            <h2>Version {item.revision}</h2>
            <p>
              <time dateTime={item.at}>
                {new Date(item.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
              </time>
            </p>
            <p>
              Changed:{" "}
              {revisionChanges(revisions[index + 1]?.snapshot, item.snapshot).join(", ") ||
                "Only its status"}
            </p>
            <details className="desk-disclosure">
              <summary>Read saved story</summary>
              <div className="owner-review-body">
                <h3>{item.snapshot.headline}</h3>
                <p>{item.snapshot.standfirst}</p>
                {storyBlocks(item.snapshot).map((block) => {
                  if (block.kind === "heading") return <h4 key={block.id}>{block.text}</h4>;
                  if (block.kind === "paragraph")
                    return <p key={block.id}>{block.parts.map((part) => part.text).join("")}</p>;
                  if (block.kind === "quote")
                    return <blockquote key={block.id}>{block.text}</blockquote>;
                  if (block.kind === "list")
                    return (
                      <ul key={block.id}>
                        {block.items.map((parts, itemIndex) => (
                          <li key={itemIndex}>{parts.map((part) => part.text).join("")}</li>
                        ))}
                      </ul>
                    );
                  if (block.kind === "callout")
                    return <p key={block.id}>{block.parts.map((part) => part.text).join("")}</p>;
                  if (block.kind === "youtube") return <p key={block.id}>Video: {block.title}</p>;
                  return <p key={block.id}>Media: {block.caption}</p>;
                })}
              </div>
            </details>
          </li>
        ))}
      </ol>
    </main>
  );
}
