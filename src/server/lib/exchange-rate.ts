import { env } from "cloudflare:workers";
import { z } from "zod";

/** The ECB publishes its reference rates once per working day. */
const REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;
const KV_KEY = "exchange-rates:usd";
/** Frankfurter serves the ECB reference rates as JSON, without an API key. */
const RATES_URL =
  "https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,AUD";

const ratesSchema = z.object({
  EUR: z.number().positive(),
  GBP: z.number().positive(),
  AUD: z.number().positive(),
});
const storedRatesSchema = z.object({
  rates: ratesSchema,
  fetchedAt: z.number(),
});

/** Units of each currency one US dollar buys. */
type RatesPerUsd = z.infer<typeof ratesSchema>;

async function fetchRatesPerUsd() {
  const response = await fetch(RATES_URL);
  if (!response.ok) {
    throw new Error(`Exchange rate request failed: ${response.status}`);
  }
  return z.object({ rates: ratesSchema }).parse(await response.json()).rates;
}

/** The latest ECB reference rates against the US dollar. The last rates stay
 *  stored, so an outage of the rate source keeps the previous day's rates
 *  instead of breaking every page that shows CPC in euros or pounds. */
export async function getRatesPerUsd(): Promise<RatesPerUsd> {
  const stored = storedRatesSchema.safeParse(
    await env.KV.get(KV_KEY, { type: "json" }),
  );
  if (stored.success) {
    // A fetch time in the future can only come from a bad write; refresh
    // instead of trusting it until that time arrives.
    const age = Date.now() - stored.data.fetchedAt;
    if (age >= 0 && age < REFRESH_AFTER_MS) return stored.data.rates;
  }

  let rates: RatesPerUsd;
  try {
    rates = await fetchRatesPerUsd();
  } catch (error) {
    if (!stored.success) throw error;
    console.error("Refreshing the exchange rates failed", { error });
    return stored.data.rates;
  }
  // Requests refreshing at once can hit KV's one write per second per key;
  // the rates they fetched are still good to use.
  await env.KV.put(
    KV_KEY,
    JSON.stringify({ rates, fetchedAt: Date.now() }),
  ).catch((error: unknown) =>
    console.error("Storing the exchange rates failed", { error }),
  );
  return rates;
}
