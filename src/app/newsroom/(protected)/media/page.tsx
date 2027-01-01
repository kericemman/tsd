import { NewsroomMediaLibrary } from "@/components/newsroom-media-library";
import { currentStaff } from "@/modules/newsroom/auth";

export const dynamic = "force-dynamic";

export default async function NewsroomMediaPage() {
  const actor = await currentStaff();
  return (
    <main className="newsroom-shell newsroom-media-page">
      <header className="newsroom-top">
        <div>
          <p className="eyebrow">NEWSROOM / LIBRARY</p>
          <h1>Media library</h1>
          <p>Review image provenance, rights and story use from one place.</p>
        </div>
      </header>
      <NewsroomMediaLibrary canReview={actor?.role === "super_admin" || actor?.role === "editor"} />
    </main>
  );
}
