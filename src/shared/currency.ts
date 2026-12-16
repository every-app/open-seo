export enum Currency {
  Usd = "usd",
  Eur = "eur",
  Gbp = "gbp",
  Aud = "aud",
}

export const CURRENCY_SYMBOLS: Record<Currency, string> = {
  [Currency.Usd]: "$",
  [Currency.Eur]: "€",
  [Currency.Gbp]: "£",
  [Currency.Aud]: "A$",
};

/** How a sentence names the currency: "CPC now shows in euros". */
export const CURRENCY_NAMES: Record<Currency, string> = {
  [Currency.Usd]: "US dollars",
  [Currency.Eur]: "euros",
  [Currency.Gbp]: "British pounds",
  [Currency.Aud]: "Australian dollars",
};

/** Euro area members (ISO 3166-1 alpha-2), as of Bulgaria joining in 2026. */
const EURO_AREA_COUNTRIES = new Set([
  "AT",
  "BE",
  "BG",
  "CY",
  "DE",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PT",
  "SI",
  "SK",
]);

/** The currency for a user who hasn't picked one. `country` is Cloudflare's
 *  CF-IPCountry: visitors in the UK read pounds, in the euro area euros, in
 *  Australia Australian dollars, and everyone else dollars. */
export function currencyForCountry(country: string | null) {
  if (country === "GB") return Currency.Gbp;
  if (country === "AU") return Currency.Aud;
  return country && EURO_AREA_COUNTRIES.has(country)
    ? Currency.Eur
    : Currency.Usd;
}
