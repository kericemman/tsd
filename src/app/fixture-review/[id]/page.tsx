import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { storyRecordSchema, toPublishedArticle } from "@/modules/newsroom/story";
import { ArticleView } from "@/components/article-view";

export default async function FixtureReview({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV !== "development" || process.env.TSD_REVIEW_SERVER !== "true")
    notFound();
  const { id } = await params;
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== "tsd_dev") notFound();
  const record = await db.collection("articles").findOne({ id, fixtureMarker: "tsd-review-v1" });
  if (!record) notFound();
  const story = storyRecordSchema.parse(record);
  const article = toPublishedArticle({ ...story, publishedAt: story.createdAt });
  const sourceId = "11111111-1111-4111-8111-111111111111";
  const diagram = {
    src: "/fixtures/technology-diagram.svg",
    alt: "Synthetic network diagram",
    width: 1200,
    height: 630,
    caption: "Conceptual illustration for layout testing",
    credit: "Tech Stories Daily · synthetic fixture",
  };
  if (record.slug === "tsd-dev-fixture-completed") {
    article.hero = diagram;
    article.sources = [
      {
        id: sourceId,
        number: 1,
        publisher: "Fixture",
        title: "Synthetic source",
        url: "https://example.org",
        authority: "Primary",
      },
    ];
    article.blocks = [
      {
        kind: "paragraph",
        id: "fixture-intro",
        parts: [
          {
            text: "Synthetic introduction for reviewing the article layout.",
            sourceIds: [sourceId],
          },
        ],
      },
      { kind: "media", id: "fixture-diagram", assetId: sourceId, ...diagram },
      { kind: "heading", id: "fixture-context", level: 2, text: "Context" },
      {
        kind: "youtube",
        id: "fixture-video",
        videoId: "cKxRvEZd3Mw",
        title: "Hello World - Machine Learning Recipes #1",
        attribution: "Google for Developers",
      },
      {
        kind: "paragraph",
        id: "fixture-end",
        parts: [{ text: "Synthetic closing context.", sourceIds: [sourceId] }],
      },
    ];
  }
  return (
    <main style={{ maxWidth: 900, margin: "auto", padding: 24 }}>
      <p>
        Development fixture · {story.status.replaceAll("_", " ")} · revision {story.revision}
      </p>
      <ArticleView article={article} />
    </main>
  );
}
