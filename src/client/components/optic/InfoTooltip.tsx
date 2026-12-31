import { useState } from "react";
import { InfoIcon } from "@phosphor-icons/react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";

enum HelpState {
  Closed,
  Preview,
  Pressed,
}

export function InfoTooltip({
  label,
  children,
}: {
  label: string;
  children: string;
}) {
  const [state, setState] = useState(HelpState.Closed);
  const pressed = state === HelpState.Pressed;
  return (
    <Tooltip
      open={state !== HelpState.Closed}
      onOpenChange={(next, { reason }) => {
        // Keep an explicit click or tap open through mouseleave.
        if (pressed && reason === "trigger-hover") return;
        setState(next ? HelpState.Preview : HelpState.Closed);
      }}
    >
      <TooltipTrigger
        type="button"
        className="o-info-tooltip"
        aria-label={label}
        aria-description={children}
        delay={300}
        closeOnClick={false}
        onClick={() => setState(pressed ? HelpState.Closed : HelpState.Pressed)}
      >
        <InfoIcon aria-hidden />
      </TooltipTrigger>
      <TooltipContent role="tooltip">{children}</TooltipContent>
    </Tooltip>
  );
}
