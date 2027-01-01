import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import Image from "next/image";
import { brand } from "@/modules/domain/brand";
import { NewsroomSignInForm } from "@/components/newsroom-sign-in-form";

export const metadata = {
  title: "Editorial access",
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
    <main className="admin-login">
      <section className="admin-login-story">
        <div className="admin-login-brand">
          <Image
            src={brand.assets.monogramReversed}
            alt=""
            width={52}
            height={25}
            style={{ width: 52, height: "auto" }}
            unoptimized
          />
          <span>
            <strong>{brand.shortName} NEWSROOM</strong>
            <small>EDITORIAL STUDIO</small>
          </span>
        </div>
        <div>
          <p className="eyebrow">PRIVATE WORKSPACE</p>
          <h1>
            Journalism starts
            <br />
            with judgment.
          </h1>
          <p>Research, edit and publish with a clear record of every decision.</p>
        </div>
        <div className="admin-login-foot">
          <span>Tech Stories Daily · Private editorial workspace</span>
          <span>Secure staff access</span>
        </div>
      </section>
      <section className="admin-login-form-wrap">
        <div className="admin-login-card">
          <p className="eyebrow">WELCOME BACK</p>
          <h2>Sign in to the newsroom</h2>
          <p>Use your staff credentials to continue.</p>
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
          <p className="admin-login-help">Access is limited to authorized editorial staff.</p>
        </div>
      </section>
    </main>
  );
}
