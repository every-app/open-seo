import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { getRatesPerUsd } from "@/server/lib/exchange-rate";
import { Currency } from "@/shared/currency";

/** Units of the currency one US dollar buys. */
async function perUsd(currency: Currency) {
  switch (currency) {
    case Currency.Usd:
      return 1;
    case Currency.Eur:
      return (await getRatesPerUsd()).EUR;
    case Currency.Gbp:
      return (await getRatesPerUsd()).GBP;
    case Currency.Aud:
      return (await getRatesPerUsd()).AUD;
  }
}

/** The user's saved currency, or `fallback` when they haven't picked one,
 *  with how many units of it one US dollar buys. CPC is stored in US
 *  dollars, so it shows in dollars when no exchange rate can be found. */
async function get(input: { userId: string; fallback: Currency }) {
  const currency =
    (await AuthRepository.getCurrency(input.userId)) ?? input.fallback;
  try {
    return { currency, perUsd: await perUsd(currency) };
  } catch (error) {
    console.error("Exchange rate lookup failed; showing US dollars", {
      error,
    });
    return { currency: Currency.Usd, perUsd: 1 };
  }
}

async function set(input: { userId: string; currency: Currency }) {
  await AuthRepository.setCurrency(input.userId, input.currency);
}

export const CurrencyService = { get, set };
