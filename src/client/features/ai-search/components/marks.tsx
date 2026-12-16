import type { ReactNode } from "react";
import { Switch } from "@/client/components/optic";
import { EngineIcon } from "@/client/features/ai-visibility/EngineIcon";
import type { AiEngine } from "@/shared/ai-visibility";
import type { PromptExplorerModel } from "@/types/schemas/ai-search";

const ENGINES = {
  chat_gpt: "chatgpt",
  claude: "claude",
  gemini: "gemini",
  perplexity: "perplexity",
} as const satisfies Record<PromptExplorerModel, AiEngine>;

export function ModelIcon({ k }: { k: keyof typeof ENGINES }) {
  return <EngineIcon engine={ENGINES[k]} className="pe-model-ic" aria-hidden />;
}

const relative = new Intl.RelativeTimeFormat("en", {
  numeric: "auto",
  style: "short",
});

/** "5 min. ago", "3 hr. ago", "yesterday". */
export function ago(timestamp: number) {
  if (Number.isNaN(timestamp)) return "";
  const minutes = Math.round((timestamp - Date.now()) / 60_000);
  if (Math.abs(minutes) < 1) return "just now";
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

/** A setting with its explanation on the left and a switch on the right. */
export function ToggleRow({
  id,
  label,
  help,
  checked,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  help: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="o-toggle-row" data-disabled={disabled ? "" : undefined}>
      <span>
        <b id={`${id}-label`}>{label}</b>
        <small id={`${id}-help`}>{help}</small>
      </span>
      <Switch
        id={id}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-help`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}
