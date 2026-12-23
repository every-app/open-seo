import type { BillingCustomerContext } from "@/server/billing/subscription";
import { AppError } from "@/server/lib/errors";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import {
  getOptionalEnvValue,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";

type MozAccess = Pick<BillingCustomerContext, "organizationId" | "userId">;

// Self-hosted deployments opt in with their own token. Hosted rollouts also
// require Flagship approval, even for a saved provider or an existing cache hit.
export async function mozEnabled({ organizationId, userId }: MozAccess) {
  if (!(await getOptionalEnvValue("MOZ_API_TOKEN"))?.trim()) return false;
  if (!(await isHostedServerAuthMode())) return true;
  try {
    return await isFeatureFlagOn(FeatureFlag.MozBacklinks, {
      organizationId,
      userId,
    });
  } catch (error) {
    console.warn("feature-flags.read-failed (moz-backlinks):", error);
    return false;
  }
}

export async function requireMoz(customer: MozAccess) {
  if (!(await mozEnabled(customer))) throw new AppError("NOT_FOUND");
}
