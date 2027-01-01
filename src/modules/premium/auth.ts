import { cookies } from "next/headers";
import { cache } from "react";
import { premiumUserForSession } from "./auth-store";

export const premiumCookieName =
  process.env.NODE_ENV === "production" ? "__Host-tdag_premium" : "tdag_premium";

export const currentPremiumUser = cache(async () =>
  premiumUserForSession((await cookies()).get(premiumCookieName)?.value),
);
