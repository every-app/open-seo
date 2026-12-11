import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { CurrencyService } from "@/server/auth/currency";
import { requireAuthenticatedContext } from "@/serverFunctions/middleware";
import { Currency, currencyForCountry } from "@/shared/currency";

export const getCurrency = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(({ context }) =>
    CurrencyService.get({
      userId: context.userId,
      fallback: currencyForCountry(getRequest().headers.get("cf-ipcountry")),
    }),
  );

export const setCurrency = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(z.object({ currency: z.enum(Currency) }))
  .handler(({ data, context }) =>
    CurrencyService.set({ userId: context.userId, currency: data.currency }),
  );
