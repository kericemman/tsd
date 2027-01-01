/** Links stay hidden until the feature behind them works for readers. */
export function publicFeatures(source: Record<string, string | undefined> = process.env) {
  const accounts = source.PUBLIC_ACCOUNTS_OPEN === "true";
  return {
    /** No screen exists yet for writing a brief, so there is never one to read. */
    brief: false as boolean,
    /** Personalised reading is not built. */
    forYou: false as boolean,
    accounts,
    premium: accounts && source.PREMIUM_CHECKOUT_OPEN === "true",
  };
}
