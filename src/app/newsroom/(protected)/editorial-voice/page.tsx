import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { getEditorialProfile } from "@/modules/production/editorial-profile";
import { tsdEditorialVoice } from "@/modules/production/editorial-voice";
import { EditorialVoiceForm } from "@/components/editorial-voice-form";
import { DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editorial voice", robots: { index: false, follow: false } };
export default async function EditorialVoicePage() {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (actor.role !== "super_admin") redirect("/newsroom");
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="EDITORIAL SETTINGS"
        title="Editorial voice"
        description="Manage writing guidance and examples for new AI-assisted drafts."
      />
      <section className="desk-item">
        <h2>Required writing standards</h2>
        <p>{tsdEditorialVoice.instructions}</p>
      </section>
      <EditorialVoiceForm initial={await getEditorialProfile()} />
    </main>
  );
}
