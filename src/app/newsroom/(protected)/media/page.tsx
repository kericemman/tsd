import { NewsroomMediaLibrary } from "@/components/newsroom-media-library";
import { currentStaff } from "@/modules/newsroom/auth";

export const dynamic = "force-dynamic";

export default async function NewsroomMediaPage() {
  const actor = await currentStaff();
  return (
    <main className="newsroom-shell newsroom-media-page">
      <header className="newsroom-top">
        <div>
          <h1>Pictures</h1>
          <p>Add pictures, check their rights and see where they are used.</p>
        </div>
      </header>
      <NewsroomMediaLibrary canReview={actor?.role === "super_admin" || actor?.role === "editor"} />
    </main>
  );
}
