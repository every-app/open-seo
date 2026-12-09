import type { ComponentType, ReactNode } from "react";
import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import { Panel, SectionMessage, Spinner } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

/**
 * A state that takes the chat's place: a gate, a failure, or a wait. It keeps
 * the chat's title row and puts its panel where the chat's welcome card sits,
 * so opting in or recovering swaps the content without moving the page.
 */
export function SamScreen({ children }: { children: ReactNode }) {
  return (
    <div className="o-area-reports">
      <div className="o-page o-sam">
        <header className="o-head o-sam-head">
          <h1>Sam</h1>
        </header>
        <div className="o-sam-scroll">
          <div className="o-sam-col">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** Waiting on the chat list, the setup check, or a new chat. */
export function SamPending({ label }: { label: string }) {
  return (
    <SamScreen>
      <div className="o-sam-wait" role="status">
        <Spinner />
        <span>{label}</span>
      </div>
    </SamScreen>
  );
}

export function SamError({
  title,
  error,
  fallback,
  onRetry,
  retrying = false,
}: {
  title: string;
  error: unknown;
  fallback: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <SamScreen>
      <Panel>
        <SectionMessage
          icon={WarningIcon}
          tone="bad"
          title={title}
          actions={
            onRetry ? (
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                disabled={retrying}
                onClick={onRetry}
              >
                {retrying ? (
                  <Spinner size="xs" />
                ) : (
                  <ArrowClockwiseIcon aria-hidden />
                )}
                Try again
              </button>
            ) : null
          }
        >
          {getStandardErrorMessage(error, fallback)}
        </SectionMessage>
      </Panel>
    </SamScreen>
  );
}

/**
 * A gate: the app's first-run shape (icon on the title's line, a few short
 * paragraphs, its actions on the text edge).
 */
export function SamGate({
  icon: Icon,
  tone = "neutral",
  title,
  children,
  actions,
}: {
  icon: ComponentType<{ "aria-hidden"?: boolean }>;
  tone?: "neutral" | "warn";
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <SamScreen>
      <Panel labelledBy="sam-gate-title">
        <div className="o-msg o-msg-page o-sam-gate">
          <span className={tone === "warn" ? "o-ic o-warn" : "o-ic"}>
            <Icon aria-hidden />
          </span>
          <h3 id="sam-gate-title">{title}</h3>
          {children}
          <div className="o-actions">{actions}</div>
        </div>
      </Panel>
    </SamScreen>
  );
}
