import type { ComponentType, ReactNode } from "react";
import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import { Panel, SectionMessage, Spinner } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

/**
 * A state that takes the chat's place: a gate, a failure, or a wait. One glass
 * panel centred in the page, sized to its content.
 */
export function SamScreen({
  wide = false,
  children,
}: {
  /** Room for a gate with instructions, rather than a one-line message. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="o-area-reports">
      <div className="o-page o-sam-screen">
        <div className={wide ? "o-sam-screen-box o-wide" : "o-sam-screen-box"}>
          {children}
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

/** A gate: an icon, a title, a few short paragraphs, and its actions. */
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
    <SamScreen wide>
      <Panel className="o-sam-gate">
        <span
          className={tone === "warn" ? "o-sam-gate-ic o-warn" : "o-sam-gate-ic"}
        >
          <Icon aria-hidden />
        </span>
        <h1>{title}</h1>
        <div className="o-sam-gate-body">{children}</div>
        <div className="o-sam-gate-actions">{actions}</div>
      </Panel>
    </SamScreen>
  );
}
