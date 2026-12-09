import { useEffect, useState } from "react";
import { getAgentSetupPrompt } from "../../../src/client/features/ai-mcp/agentSetupPrompt";
import { ONE_CLICK_INSTALLS } from "../../../src/client/features/ai-mcp/agentInstalls";

const BUTTON_CLASS =
  "inline-flex h-10 items-center gap-2 rounded-md border border-fd-border px-4 text-sm font-medium text-fd-foreground no-underline transition-colors hover:border-fd-foreground";

const SETUP_PROMPT = getAgentSetupPrompt("https://app.openseo.so");

// The app's "Add to ChatGPT" and "Add to Claude" links, with its icons. Each
// page passes its own button classes so the links match the buttons around them.
export function AddToAgentLinks({ className }: { className: string }) {
  return ONE_CLICK_INSTALLS.map(({ agent, name, href, Icon }) => (
    <a
      key={agent}
      href={href}
      target="_blank"
      rel="noreferrer"
      className={className}
    >
      <Icon width={16} height={16} />
      Add to {name}
    </a>
  ));
}

// The same links as a row of buttons, for MDX pages. Skill pages add a button
// that copies the setup prompt, for agents without a one-click install.
export function AddToAgentButtons({
  copySetupPrompt = false,
}: {
  copySetupPrompt?: boolean;
}) {
  return (
    <div className="not-prose my-6 flex flex-wrap gap-3">
      <AddToAgentLinks className={BUTTON_CLASS} />
      {copySetupPrompt ? <CopySetupPromptButton /> : null}
    </div>
  );
}

type CopyStatus = "idle" | "copied" | "failed";

const COPY_LABELS: Record<CopyStatus, string> = {
  idle: "Copy setup prompt",
  copied: "Copied",
  failed: "Couldn't copy",
};

function CopySetupPromptButton() {
  const [status, setStatus] = useState<CopyStatus>("idle");

  useEffect(() => {
    if (status === "idle") return;
    const id = window.setTimeout(() => setStatus("idle"), 2000);
    return () => window.clearTimeout(id);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(SETUP_PROMPT);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <button type="button" onClick={copy} className={BUTTON_CLASS}>
      <svg
        width={16}
        height={16}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="9" y="9" width="13" height="13" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </svg>
      <span aria-live="polite">{COPY_LABELS[status]}</span>
    </button>
  );
}
