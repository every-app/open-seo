import type { ReactNode } from "react";
import { CopyButton } from "@/client/components/optic";
import {
  Section,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";

export const helpLinkClassName = "o-ws-link";

/** A terminal command with a copy button on its centre line. */
export function CommandBlock({ command }: { command: string }) {
  return (
    <div className="o-ws-cmd">
      <pre>
        <code>{command}</code>
      </pre>
      <CopyButton
        value={command}
        successMessage="Command copied"
        label="Copy command"
        variant="quiet"
        iconOnly
      />
    </div>
  );
}

/**
 * Instructions for setting one secret: the self-hosting steps, or on Every
 * App the steps for the gateway, which holds the key for every app.
 */
export function SecretHelpPage({
  title,
  intro,
  everyAppIntro,
  secretName,
  steps,
  everyAppSteps,
  dashboardPasteStep,
  terminalPromptHint,
}: {
  title: string;
  intro: ReactNode;
  /** The intro on Every App, where the gateway holds the key. */
  everyAppIntro: ReactNode;
  secretName: string;
  /** The `<li>` items of the "Steps" card. */
  steps: ReactNode;
  /** The `<li>` items of the "Steps" card on Every App. */
  everyAppSteps: ReactNode;
  dashboardPasteStep: ReactNode;
  terminalPromptHint: ReactNode;
}) {
  const everyApp = isEveryAppClientAuthMode();
  return (
    <WorkspacePage title={title} description={everyApp ? everyAppIntro : intro}>
      <Section
        title="Get the key"
        description={
          everyApp ? "Not an owner or admin? Send this page to one." : undefined
        }
      >
        <ol className="o-ws-steps o-ws-help-steps">
          {everyApp ? everyAppSteps : steps}
        </ol>
      </Section>

      {everyApp ? null : (
        <Section title="Add it to Cloudflare Workers">
          <ol className="o-ws-steps o-ws-help-steps">
            <li>
              In Cloudflare, go to <code>Compute</code> →{" "}
              <code>Workers &amp; Pages</code> and open your OpenSEO Worker.
            </li>
            <li>
              Open <code>Settings</code>.
            </li>
            <li>
              Go to <code>Variables &amp; Secrets</code> and add a new secret
              named <code>{secretName}</code>.
            </li>
            <li>{dashboardPasteStep}</li>
          </ol>
          <div className="o-ws-help-alt">
            <p>Or set the same secret from your terminal:</p>
            <CommandBlock command={`npx wrangler secret put ${secretName}`} />
            <p className="o-ws-faint">{terminalPromptHint}</p>
          </div>
        </Section>
      )}
    </WorkspacePage>
  );
}
