import { WarningIcon, InfoIcon } from "@phosphor-icons/react";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";

const EVERY_APP_GOOGLE_SETUP_URL =
  "https://everyapp.com/docs/providers/google#connect-accounts";

export function GoogleOAuthSetupWarning({
  integrationName,
  docsUrl,
}: {
  integrationName: string;
  docsUrl: string;
}) {
  if (isEveryAppClientAuthMode()) {
    // Google connects through the gateway, which holds the Google client;
    // OpenSEO holds none here (server/features/google/googleAccess.ts).
    return (
      <div className="o-ws-note">
        <InfoIcon aria-hidden />
        <div className="o-ws-note-text">
          <p>
            <b>Add Google to Every App first.</b> An owner or admin does this
            once: create a Google OAuth client with the redirect URI{" "}
            <code>
              https://&lt;your gateway&gt;/connect/google-workspace/callback
            </code>
            , then paste its client ID and secret in Every App under Manage
            workspace → Providers, or run{" "}
            <code>
              pnpm everyapp secret set GOOGLE_WORKSPACE_CLIENT_ID
              GOOGLE_WORKSPACE_CLIENT_SECRET
            </code>
            . Then connect {integrationName} here.
          </p>
          <p>
            <SafeExternalLink
              url={EVERY_APP_GOOGLE_SETUP_URL}
              label="How to add a provider"
              className="o-ws-ext"
            />
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="o-ws-note o-ws-note-warn">
      <WarningIcon aria-hidden />
      <div className="o-ws-note-text">
        <p>
          <b>Google OAuth client not configured.</b> Add your Google client ID
          and secret to this OpenSEO deployment before connecting{" "}
          {integrationName}.
        </p>
        <p>
          <SafeExternalLink
            url={docsUrl}
            label="Open setup guide"
            className="o-ws-ext"
          />
        </p>
      </div>
    </div>
  );
}
