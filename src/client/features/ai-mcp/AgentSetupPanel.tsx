import { CaretDownIcon } from "@phosphor-icons/react";
import { ONE_CLICK_INSTALLS } from "./agentInstalls";
import { btnClass, CopyButton } from "@/client/components/optic";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import { captureClientEvent } from "@/client/lib/posthog";

export const AGENT_SETUP_DOCS_URL = "https://openseo.so/docs/agent-setup";

export const AGENT_SETUP_DESCRIPTION =
  "Copy the setup prompt and paste it into your agent. It configures OpenSEO for you.";

export function AgentSetupPanel({ prompt }: { prompt: string }) {
  return (
    <div className="mt-6 flex flex-col gap-3">
      {ONE_CLICK_INSTALLS.map(({ agent, name, href, Icon }) => (
        <a
          key={agent}
          href={href}
          target="_blank"
          rel="noreferrer"
          className={btnClass("primary", "lg")}
          onClick={() =>
            captureClientEvent("onboarding:add_to_agent_click", { agent })
          }
        >
          <Icon aria-hidden />
          Add to {name}
        </a>
      ))}
      <Collapsible>
        <CollapsibleTrigger className="o-ob-disclosure min-h-6 text-left text-balance pointer-coarse:min-h-11">
          <CaretDownIcon aria-hidden className="shrink-0" />
          Other agents (Claude Code, Codex, Grok Bot, etc.)
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <p className="o-auth-text">Paste the setup prompt into your agent.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <CopyButton
              size="md"
              value={prompt}
              label="Copy setup prompt"
              successMessage="Setup prompt copied"
              onCopy={() => captureClientEvent("onboarding:setup_prompt_copy")}
            />
            <a
              href={AGENT_SETUP_DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className={btnClass("quiet")}
            >
              Manual setup
            </a>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
