import { createServerFn } from "@tanstack/react-start";
import { TermsAcceptanceService } from "@/server/auth/terms-acceptance";
import { requireAuthenticatedRead } from "@/serverFunctions/middleware";

export const acceptTermsUpdate = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedRead)
  .handler(async ({ context }) =>
    TermsAcceptanceService.acceptCurrentTerms(context.userId),
  );
