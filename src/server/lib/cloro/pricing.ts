import type { AiEngine, AiModelApiEngine } from "@/shared/ai-visibility";

// Cloro Enterprise 5K plan rate: $0.31 per 1,000 credits ($5,000/mo for ~16.39M
// credits; actual ~$0.305/1k, rounded up to Cloro's listed $0.31/1k rate).
export const CLORO_USD_PER_CREDIT = 0.00031;

// https://cloro.com/docs/guides/providers
// AI Overview includes one Google page (3) and the overview add-on (2).
export function cloroAiUsd(
  engine: Exclude<AiEngine, AiModelApiEngine>,
  mode: "live" | "queued",
) {
  const base = engine === "chatgpt" || engine === "google_ai_overview" ? 5 : 4;
  return (base + (mode === "live" ? 2 : 0)) * CLORO_USD_PER_CREDIT;
}
