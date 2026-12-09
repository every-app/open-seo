import type { ReactNode } from "react";
import { PackageIcon } from "@phosphor-icons/react";
import { CopyButton } from "@/client/components/optic";
import type { BtnVariant } from "@/client/components/optic/Button";

export const AGENT_SETUP_DOCS_URL = "https://openseo.so/docs/agent-setup";

export const AGENT_SETUP_DESCRIPTION =
  "Copy the setup prompt and paste it into your agent. It configures OpenSEO for you.";

export function AgentSetupPanel({
  prompt,
  onCopy,
  copyVariant = "primary",
  actions,
  children,
}: {
  prompt: string;
  onCopy?: () => void;
  copyVariant?: BtnVariant;
  /** Buttons shown side by side under the copy button, e.g. one-click installs. */
  actions?: ReactNode;
  /** Shown under the copy button, e.g. what to do after copying. */
  children?: ReactNode;
}) {
  // Sits straight on the onboarding card: one surface, no box inside it.
  return (
    <>
      <div className="o-ob-plugin">
        <div className="o-ob-plugin-head">
          <span className="o-ob-plugin-ic">
            <PackageIcon aria-hidden />
          </span>
          <div>
            <p className="o-ob-plugin-name">OpenSEO plugin</p>
            <p className="o-ob-plugin-meta">MCP connection + SEO skills</p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <CopyButton
            variant={copyVariant}
            size="lg"
            className="w-full"
            value={prompt}
            label="Copy setup prompt"
            successMessage="Setup prompt copied"
            onCopy={onCopy}
          />
          {actions ? (
            <div className="o-ob-plugin-actions">{actions}</div>
          ) : null}
        </div>
        {children}
      </div>
    </>
  );
}
