import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { emailProvider, emailReady } from "@/modules/email/provider";
import {
  claimConfirmation,
  confirmationSent,
  deliveryFinished,
  deliveryStarted,
  preferencesToken,
  unsubscribeToken,
} from "@/modules/email/store";
import type { EmailProvider } from "@/modules/providers/contracts";
import { appUrl } from "@/lib/public-urls";

function siteUrl(path: string): string {
  return new URL(path, appUrl()).toString();
}

async function send(
  id: string,
  to: string,
  kind: "confirmation" | "welcome" | "preferences",
  subject: string,
  html: string,
  key: string,
  provider: () => EmailProvider = emailProvider,
) {
  await deliveryStarted(id, kind, key);
  try {
    const result = await provider().send({ to, subject, html, idempotencyKey: key });
    await deliveryFinished(key, result.providerMessageId);
  } catch (error) {
    await deliveryFinished(
      key,
      undefined,
      error instanceof Error ? error.message : "Unknown delivery error",
    );
    throw error;
  }
}

export async function sendConfirmation(
  id: string,
  to: string,
  token: string,
  provider?: () => EmailProvider,
) {
  const link = siteUrl(`/email/confirm?token=${encodeURIComponent(token)}`);
  await send(
    id,
    to,
    "confirmation",
    "Confirm your Tech Stories Daily email subscription",
    `<p>Confirm your request to receive the free Tech Stories Daily email briefing.</p><p><a href="${link}">Confirm subscription</a></p><p>This link expires in 24 hours. If you did not request this, ignore this message.</p>`,
    `confirm:${id}:${token.slice(0, 16)}`,
    provider,
  );
  await confirmationSent(id);
}

const preferencesLink = (id: string) =>
  siteUrl(`/email/preferences?token=${encodeURIComponent(preferencesToken(id))}`);

/** For someone who signs up again. Only the owner of the address can open the link. */
export async function sendPreferencesLink(id: string, to: string, provider?: () => EmailProvider) {
  await send(
    id,
    to,
    "preferences",
    "Update your Tech Stories Daily newsletter",
    `<p>You already receive the free Tech Stories Daily newsletter.</p><p><a href="${preferencesLink(id)}">Choose what you receive</a></p><p>If you did not ask for this, ignore this message. Nothing has changed.</p>`,
    `preferences:${id}:${randomUUID()}`,
    provider,
  );
  await confirmationSent(id);
}

/** Sends the confirmations of people who signed up while email was not working. */
export async function sendWaitingConfirmations(
  now = new Date(),
  provider?: () => EmailProvider,
  pause = 150,
): Promise<number> {
  if (!provider && !emailReady()) return 0;
  let sent = 0;
  let failedInARow = 0;
  // A few failures in a row mean the provider refuses everyone, so the rest wait for a later round.
  for (let index = 0; index < 50 && failedInARow < 3; index += 1) {
    const signup = await claimConfirmation(now);
    if (!signup) break;
    try {
      if (signup.token) await sendConfirmation(signup.id, signup.email, signup.token, provider);
      else await sendPreferencesLink(signup.id, signup.email, provider);
      sent += 1;
      failedInARow = 0;
    } catch {
      failedInARow += 1;
    }
    await wait(pause);
  }
  return sent;
}

export async function sendWelcome(id: string, to: string) {
  const link = siteUrl(`/email/unsubscribe?token=${encodeURIComponent(unsubscribeToken(id))}`);
  await send(
    id,
    to,
    "welcome",
    "Welcome to Tech Stories Daily",
    `<p>Your free Tech Stories Daily email subscription is confirmed.</p><p>You can <a href="${preferencesLink(id)}">change what you receive</a> or <a href="${link}">unsubscribe</a> at any time.</p>`,
    `welcome:${id}`,
  );
}
