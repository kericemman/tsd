import { personaSchema } from "@/modules/domain/contracts";
import { sameOrigin } from "@/modules/newsroom/security";
import { premiumForm, premiumRedirect, premiumRequestUser } from "@/modules/premium/http";
import { savePremiumOnboarding } from "@/modules/premium/store";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const user = await premiumRequestUser(request);
  if (!user) return premiumRedirect(request, "/premium/sign-in");
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const persona = personaSchema.safeParse(form.get("primaryPersona"));
  const secondary = form.getAll("secondaryPersonas").map((value) => personaSchema.safeParse(value));
  if (!persona.success || secondary.length > 3 || secondary.some((result) => !result.success))
    return premiumRedirect(request, "/premium/account?error=profile");
  try {
    await savePremiumOnboarding(user.id, user.email, {
      phoneE164: String(form.get("phoneE164") ?? ""),
      country: String(form.get("country") ?? "KE").toUpperCase(),
      primaryPersona: persona.data,
      secondaryPersonas: secondary.map((result) => result.data!),
      topics: form.getAll("topics").map(String),
      regions: form.getAll("regions").map(String),
      opportunityTypes: form.getAll("opportunityTypes").map(String),
      deliveryStyle: (form.get("deliveryStyle") || "essential") as "essential",
      whatsappConsent: form.get("whatsappConsent") === "on",
      emailConsent: form.get("emailConsent") === "on",
    });
    return premiumRedirect(request, "/premium/account?saved=1");
  } catch {
    return premiumRedirect(request, "/premium/account?error=profile");
  }
}
