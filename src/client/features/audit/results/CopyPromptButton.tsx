import { useReadOnly } from "@/client/features/team/readOnly";
import type { ComponentProps } from "react";
import { CopyButton } from "@/client/components/optic";

/** Copies a prompt for an AI coding agent, built from the audit's issues. */
export function CopyPromptButton({
  build,
  ...props
}: { build: () => Promise<string> } & Pick<
  ComponentProps<typeof CopyButton>,
  "variant" | "className" | "title" | "ariaLabel"
>) {
  if (useReadOnly()) return null;
  return (
    <CopyButton
      value={build}
      label="Copy prompt"
      successMessage="Prompt copied"
      loadFailed="Couldn't load the issues for the prompt. Try again."
      {...props}
    />
  );
}
