import { useId, useRef } from "react";
import { CheckIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react";
import { Btn } from "@/client/components/optic";
import { WEBSITE_LOGOS } from "@/client/features/integrations/WebsiteLogos";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  NEXT_PUBLISH_TEXT,
  WEBSITE_PROVIDER_NAMES,
  WebsiteChangeEffect,
  WebsiteChangeStatus,
  type WebsiteChange,
} from "@/shared/websites";
import { renderHtmlChange } from "./htmlChange";

function Outcome({ status }: { status: WebsiteChangeStatus }) {
  switch (status) {
    case WebsiteChangeStatus.Pending:
    case WebsiteChangeStatus.Applying:
      return null;
    case WebsiteChangeStatus.Applied:
      return (
        <span data-tone="ok">
          <CheckIcon aria-hidden /> Applied
        </span>
      );
    case WebsiteChangeStatus.Declined:
      return (
        <span>
          <XIcon aria-hidden /> Declined
        </span>
      );
    case WebsiteChangeStatus.Failed:
      return (
        <span data-tone="bad">
          <WarningCircleIcon aria-hidden /> Couldn’t apply
        </span>
      );
    case WebsiteChangeStatus.Unconfirmed:
      return (
        <span data-tone="bad">
          <WarningCircleIcon aria-hidden /> Not confirmed
        </span>
      );
  }
}

/** Fades a value that has more below, and lets the keyboard scroll it. */
function markScrollable(value: HTMLElement | null) {
  if (!value) return;
  const update = () => {
    const hidden = value.scrollHeight - value.clientHeight;
    // Safari can't reach a scroll area by keyboard on its own.
    value.tabIndex = hidden > 0 ? 0 : -1;
    value.toggleAttribute("data-more", hidden - value.scrollTop > 1);
  };
  const resize = new ResizeObserver(update);
  resize.observe(value);
  value.addEventListener("scroll", update);
  return () => {
    resize.disconnect();
    value.removeEventListener("scroll", update);
  };
}

function Change({
  row: { label, before, after, html },
  url,
}: {
  row: WebsiteChange["changes"][number];
  url: string;
}) {
  const page = html ? renderHtmlChange(before, after, url) : null;
  return (
    <div>
      <dt>{label}</dt>
      <dd ref={markScrollable}>
        {before && (
          <del>
            <span className="sr-only">Before: </span>
            {page ? <div className="agent-prose">{page.before}</div> : before}
          </del>
        )}
        {after && (
          <ins>
            <span className="sr-only">After: </span>
            {page ? <div className="agent-prose">{page.after}</div> : after}
          </ins>
        )}
      </dd>
      {page && page.notes.length > 0 && (
        <dd ref={markScrollable} className="agent-approval-notes">
          <ol
            aria-label="Link addresses"
            // Room for the longest number, which a scroll area would cut off.
            style={{
              paddingLeft: `${String(page.notes.length).length + 1.5}ch`,
            }}
          >
            {page.notes.map((address) => (
              <li key={address}>{address}</li>
            ))}
          </ol>
        </dd>
      )}
    </div>
  );
}

/** A change the agent wants to make, held until the user applies or declines it. */
export function ApprovalCard({
  change,
  status,
  decide,
}: {
  change: WebsiteChange;
  status: WebsiteChangeStatus;
  decide: (approve: boolean) => void;
}) {
  const { provider, title, url, changes, message } = change;
  const Logo = WEBSITE_LOGOS[provider];
  const waits = change.effect === WebsiteChangeEffect.NextPublish;
  const titleId = useId();
  const footer = useRef<HTMLElement>(null);
  const href = safeHttpUrl(url);
  const applying = status === WebsiteChangeStatus.Applying;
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
          <Logo /> {WEBSITE_PROVIDER_NAMES[provider]} MCP
        </p>
      </header>
      <dl>
        {changes.map((row, i) => (
          <Change key={i} row={row} url={url} />
        ))}
      </dl>
      <footer ref={footer} tabIndex={-1}>
        {(applying || status === WebsiteChangeStatus.Pending) && (
          <Btn
            variant="primary"
            pending={applying}
            onClick={() => choose(true)}
          >
            {applying ? "Applying" : "Apply"}
          </Btn>
        )}
        {status === WebsiteChangeStatus.Pending && (
          <>
            <Btn onClick={() => choose(false)}>Decline</Btn>
            {!message && waits && (
              <span className="agent-approval-effect">{NEXT_PUBLISH_TEXT}</span>
            )}
          </>
        )}
        {/* Always mounted, so a screen reader announces the outcome. */}
        <p role="status">
          <Outcome status={status} />
          {message ??
            (status === WebsiteChangeStatus.Applied &&
              waits &&
              NEXT_PUBLISH_TEXT)}
        </p>
      </footer>
    </section>
  );
}
