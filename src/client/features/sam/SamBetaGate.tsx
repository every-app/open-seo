import { Link } from "@tanstack/react-router";
import { SparkleIcon } from "@phosphor-icons/react";
import { SamGate } from "./SamScreens";

/**
 * Shown on the chat route until the user opts into Sam. Sam is the OpenSEO
 * MCP plus skills wrapped in an in-app chat; the agents people already use
 * run that same toolset with a more mature harness, so the primary action
 * points there and Sam is the explicit fallback.
 */
export function SamBetaGate({ onContinue }: { onContinue: () => void }) {
  return (
    <SamGate
      icon={SparkleIcon}
      title="Sam is in beta"
      actions={
        <>
          <Link className="o-btn o-btn-primary" to="/ai">
            Set up your agent
          </Link>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            onClick={onContinue}
          >
            Use Sam anyway
          </button>
        </>
      }
    >
      <p>
        Sam is the OpenSEO MCP and skills wrapped in a chat window. The agent
        you already use, like Claude Code, ChatGPT, Grok Bot, or Hermes, runs
        that same toolset on a much more capable harness. We recommend using
        OpenSEO there.
      </p>
      <p>You can still use Sam, but it is early and has rough edges.</p>
    </SamGate>
  );
}
