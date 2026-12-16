import { beforeEach, expect, it, vi } from "vitest";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { getRatesPerUsd } from "@/server/lib/exchange-rate";
import { Currency } from "@/shared/currency";
import { CurrencyService } from "./currency";

vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: { getCurrency: vi.fn(async () => Currency.Eur) },
}));
vi.mock("@/server/lib/exchange-rate", () => ({ getRatesPerUsd: vi.fn() }));

beforeEach(() => {
  vi.mocked(getRatesPerUsd).mockRejectedValue(new Error("rate source down"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("shows US dollars when no exchange rate can be found", async () => {
  expect(
    await CurrencyService.get({ userId: "user-1", fallback: Currency.Usd }),
  ).toEqual({ currency: Currency.Usd, perUsd: 1 });
});

it("converts to Australian dollars when the user picked AUD", async () => {
  vi.mocked(AuthRepository.getCurrency).mockResolvedValueOnce(Currency.Aud);
  vi.mocked(getRatesPerUsd).mockResolvedValueOnce({
    EUR: 0.9,
    GBP: 0.8,
    AUD: 1.5,
  });

  expect(
    await CurrencyService.get({ userId: "user-1", fallback: Currency.Usd }),
  ).toEqual({ currency: Currency.Aud, perUsd: 1.5 });
});
