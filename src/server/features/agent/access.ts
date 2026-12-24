import { AppError } from "@/server/lib/errors";
import {
  getFeatureFlagNumber,
  NumericFeatureFlag,
} from "@/server/lib/featureFlags";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import type { AgentContext } from "./runAgent";

export type AgentOwner = Pick<
  AgentContext,
  "userId" | "organizationId" | "projectId"
>;

export async function agentEnabled({
  userId,
  organizationId,
  projectId,
}: AgentOwner) {
  if (!(await isHostedServerAuthMode())) return true;
  const percent = await getFeatureFlagNumber(
    NumericFeatureFlag.AgentRolloutPercent,
    0,
    { userId, organizationId, projectId },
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

export async function requireAgent(target: AgentOwner) {
  if (!(await agentEnabled(target))) throw new AppError("NOT_FOUND");
}
