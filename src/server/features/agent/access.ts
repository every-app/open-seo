import { AppError } from "@/server/lib/errors";
import {
  getFeatureFlagNumber,
  NumericFeatureFlag,
} from "@/server/lib/featureFlags";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";

export async function agentEnabled(organizationId: string) {
  if (!(await isHostedServerAuthMode())) return true;
  const percent = await getFeatureFlagNumber(
    NumericFeatureFlag.AgentRolloutPercent,
  );
  if (percent <= 0) return false;
  if (percent >= 100) return true;
  // Everyone in the same workspace stays together as the rollout grows.
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(organizationId),
  );
  return (new DataView(hash).getUint32(0) / 2 ** 32) * 100 < percent;
}

export async function requireAgent(organizationId: string) {
  if (!(await agentEnabled(organizationId))) throw new AppError("NOT_FOUND");
}
