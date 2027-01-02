import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import Image from "next/image";
import { brand } from "@/modules/domain/brand";
import { NewsroomSignInForm } from "@/components/newsroom-sign-in-form";

export const metadata = {
  title: "Newsroom sign-in",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (await currentStaff()) redirect("/newsroom");
  const { error } = await searchParams;
  return (
    <main className="nr-signin">
      <div>
        <Image
          src={brand.assets.primary}
          alt={brand.name}
          width={2400}
          height={430}
          priority
          unoptimized
        />
        <h1>Newsroom sign-in</h1>
        {error && (
          <p role="alert" className="form-error">
            {error === "rate"
              ? "Too many attempts. Please try again later."
              : error === "unavailable"
                ? "The newsroom could not complete sign-in right now. Check the local app and database connection, then try again."
                : error === "origin"
                  ? "Sign-in was blocked by the browser security check. Open the newsroom sign-in page directly on localhost:3000 and try again."
                  : "Email or password is incorrect."}
          </p>
        )}
        <NewsroomSignInForm />
      </div>
    </main>
  );
}
