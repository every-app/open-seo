import { useId, useRef, type ComponentType } from "react";
import { CheckIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Btn } from "@/client/components/optic";
import { safeHttpUrl } from "@/shared/safe-url";

export enum ApprovalStatus {
  Pending = "pending",
  Applying = "applying",
  Applied = "applied",
  Declined = "declined",
  Failed = "failed",
}

export type Approval = {
  /** The website provider whose MCP server makes the change. */
  source: { name: string; Logo: ComponentType<{ "aria-hidden"?: boolean }> };
  title: string;
  /** The page that changes, or the site when the page is new. */
  url: string;
  /** `before` is empty for something new, `after` for something removed. */
  changes: { label: string; before?: string; after?: string }[];
  status: ApprovalStatus;
};

function Outcome({ status }: { status: ApprovalStatus }) {
  switch (status) {
    case ApprovalStatus.Pending:
    case ApprovalStatus.Applying:
      return null;
    case ApprovalStatus.Applied:
      return (
        <span data-tone="ok">
          <CheckIcon aria-hidden /> Applied
        </span>
      );
    case ApprovalStatus.Declined:
      return <span>Declined</span>;
    case ApprovalStatus.Failed:
      return (
        <span data-tone="bad">
          <WarningCircleIcon aria-hidden /> Couldn’t apply
        </span>
      );
  }
}

/** Safari can't reach a scroll area by keyboard on its own. */
function focusWhenScrollable(value: HTMLElement | null) {
  if (!value) return;
  const resize = new ResizeObserver(() => {
    value.tabIndex = value.scrollHeight > value.clientHeight ? 0 : -1;
  });
  resize.observe(value);
  return () => resize.disconnect();
}

/** A change the agent wants to make, held until the user applies or declines it. */
export function ApprovalCard({
  approval: { source, title, url, changes, status },
  decide,
}: {
  approval: Approval;
  decide: (approve: boolean) => void;
}) {
  const titleId = useId();
  const footer = useRef<HTMLElement>(null);
  const href = safeHttpUrl(url);
  const applying = status === ApprovalStatus.Applying;
  const address = url.replace(/^https?:\/\//, "");
  const choose = (approve: boolean) => {
    // The pressed button goes away, so keep keyboard focus on the card.
    footer.current?.focus();
    decide(approve);
  };
  return (
    <section className="agent-approval" aria-labelledby={titleId}>
      <header>
        <div>
          <h3 id={titleId}>{title}</h3>
          {href ? (
            <a href={href} target="_blank" rel="noreferrer">
              {address}
            </a>
          ) : (
            address
          )}
        </div>
        <p>
          <source.Logo aria-hidden /> {source.name} MCP
        </p>
      </header>
      <dl>
        {changes.map(({ label, before, after }, i) => (
          <div key={i}>
            <dt>{label}</dt>
            <dd ref={focusWhenScrollable}>
              {before && (
                <del>
                  <span className="sr-only">Before: </span>
                  {before}
                </del>
              )}
              {after && (
                <ins>
                  <span className="sr-only">After: </span>
                  {after}
                </ins>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <footer ref={footer} tabIndex={-1}>
        {(applying || status === ApprovalStatus.Pending) && (
          <Btn
            variant="primary"
            pending={applying}
            onClick={() => choose(true)}
          >
            {applying ? "Applying" : "Apply"}
          </Btn>
        )}
        {status === ApprovalStatus.Pending && (
          <Btn onClick={() => choose(false)}>Decline</Btn>
        )}
        {/* Always mounted, so a screen reader announces the outcome. */}
        <p role="status">
          <Outcome status={status} />
        </p>
      </footer>
    </section>
  );
}
