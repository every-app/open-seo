import { Link } from "@tanstack/react-router";
import {
  ArrowSquareOutIcon,
  ShieldWarningIcon,
  WrenchIcon,
} from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import { SamGate } from "./SamScreens";

export function SamSetupGate({
  errorMessage,
  isRefetching,
  onRetry,
}: {
  errorMessage: string | null;
  isRefetching: boolean;
  onRetry: () => void;
}) {
  return (
    <SamGate
      icon={WrenchIcon}
      tone="warn"
      title="Turn on AI features"
      actions={
        <>
          <button
            type="button"
            className="o-btn o-btn-primary"
            disabled={isRefetching}
            onClick={onRetry}
          >
            {isRefetching ? <Spinner size="xs" /> : null}
            Confirm API key
          </button>
          <a
            className="o-btn o-btn-secondary"
            href="https://openrouter.ai/settings/keys"
            target="_blank"
            rel="noreferrer"
          >
            Open OpenRouter keys
            <ArrowSquareOutIcon aria-hidden />
          </a>
        </>
      }
    >
      {isEveryAppClientAuthMode() ? (
        <p>
          Sam, OpenSEO&apos;s in-app AI agent, uses OpenRouter through your
          Every App gateway. An admin creates a key on OpenRouter and sets it on
          the gateway with{" "}
          <code>pnpm everyapp secret set OPENROUTER_API_KEY</code>, then
          confirms here.
        </p>
      ) : (
        <p>
          Sam, OpenSEO&apos;s in-app AI agent, needs an OpenRouter API key.
          Create a key on OpenRouter, set it as the{" "}
          <code>OPENROUTER_API_KEY</code> environment variable, restart OpenSEO,
          then confirm here.
        </p>
      )}
      <p className="o-sam-gate-note">
        Step-by-step instructions for every deployment are in the{" "}
        <Link to="/help/openrouter-api-key">
          OpenRouter API key setup guide
        </Link>
        .
      </p>
      {errorMessage ? (
        <div className="o-notice" role="alert">
          <ShieldWarningIcon aria-hidden />
          <span>{errorMessage}</span>
        </div>
      ) : null}
    </SamGate>
  );
}
