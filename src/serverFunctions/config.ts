import { createServerFn } from "@tanstack/react-start";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import { requireAuthenticatedRead } from "@/serverFunctions/middleware";

export const getSeoApiKeyStatus = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedRead)
  .handler(async () => {
    const configured = await hasDataforseoAccess();
    // A failed flag read must never suggest that the user's API key is broken.
    const outage = await isFeatureFlagOn(FeatureFlag.DataforseoOutage).catch(
      () => false,
    );
    return { configured, outage };
  });
