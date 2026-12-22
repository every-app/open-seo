import { createFileRoute } from "@tanstack/react-router";
import { handleWebsiteOAuthCallback } from "@/server/features/websites/websiteOAuth";
import { AppError } from "@/server/lib/errors";
import { responseForAppError } from "@/server/lib/http-errors";

export const Route = createFileRoute("/api/websites/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        try {
          return await handleWebsiteOAuthCallback(request);
        } catch (error) {
          // The browser is mid-redirect, so an expired session should land on
          // the error page, not a bare status body.
          if (error instanceof AppError)
            return new Response(null, {
              status: 303,
              headers: {
                Location: `/auth-error?error=${error.code.toLowerCase()}`,
              },
            });
          return responseForAppError(error, "Website sign-in failed");
        }
      },
    },
  },
});
