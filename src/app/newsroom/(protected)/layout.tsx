import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { currentStaff } from "@/modules/newsroom/auth";
import { newsroomStoryCounts } from "@/modules/newsroom/store";
import { countStoryView, resolveStoryView } from "@/modules/newsroom/views";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false, noarchive: true } };

export default async function ProtectedNewsroomLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentStaff();
  if (!actor?.active) redirect("/newsroom/sign-in");
  const waiting = countStoryView(
    await newsroomStoryCounts(),
    resolveStoryView("approvals").statuses,
  );
  return (
    <AdminShell actor={{ name: actor.name, role: actor.role }} waiting={waiting}>
      {children}
    </AdminShell>
  );
}
