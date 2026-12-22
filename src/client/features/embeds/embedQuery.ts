import type { z } from "zod";
import type { EmbedReads } from "@/server/features/embeds/embedReads";
import { embedDataPath } from "@/shared/embeds";
import { Currency } from "@/shared/currency";

// A public page has no signed-in viewer's currency settings.
export const embedMoney = { currency: Currency.Usd, perUsd: 1 };

type Result<Q extends keyof EmbedReads> = NonNullable<
  Awaited<ReturnType<EmbedReads[Q]["run"]>>
>;

export function embedQuery<Q extends keyof EmbedReads>(
  token: string,
  query: Q,
  input: Omit<z.input<EmbedReads[Q]["schema"]>, "projectId">,
) {
  return {
    queryKey: ["embed", token, query, input],
    queryFn: async (): Promise<Result<Q>> => {
      const response = await fetch(embedDataPath(token), {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, input }),
      });
      if (!response.ok)
        throw new Error("Couldn’t load this report. Refresh to try again.");
      return response.json();
    },
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  };
}
