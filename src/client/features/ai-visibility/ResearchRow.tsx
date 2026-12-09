import type { ReactNode } from "react";
import { CaretRightIcon, ArrowSquareOutIcon } from "@phosphor-icons/react";
import { Checkbox, Favicon } from "@/client/components/optic";
import { safeHttpUrl } from "@/shared/safe-url";
import type { AiResearchedPrompt } from "@/shared/ai-visibility";
import type { ResearchColumns } from "./PromptResearchKeyword";

export function Th({ children, help }: { children: ReactNode; help?: string }) {
  return (
    <span role="columnheader">
      <span className="o-th o-static" title={help}>
        {children}
      </span>
    </span>
  );
}

export function ResearchRow({
  columns,
  prompt,
  checked,
  onCheck,
  expanded,
  onToggle,
}: {
  columns: ResearchColumns;
  prompt: AiResearchedPrompt;
  checked: boolean;
  onCheck: (on: boolean) => void;
  expanded: boolean;
  onToggle: () => void;
}) {
  const domains = [...new Set(prompt.sources.map((source) => source.domain))];
  return (
    <>
      <div
        className="o-row av-rrow"
        role="row"
        data-checked={checked ? "" : undefined}
        data-open={expanded ? "" : undefined}
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter") {
            event.preventDefault();
            onToggle();
          } else if (event.key === " " && !prompt.tracked) {
            event.preventDefault();
            onCheck(!checked);
          }
        }}
      >
        <span className="o-cell o-cb" role="cell">
          {prompt.tracked ? (
            <span className="av-tracked-dot" title="Already tracked" />
          ) : (
            <Checkbox
              label={`Select ${prompt.text}`}
              checked={checked}
              onChange={(on) => onCheck(on)}
            />
          )}
        </span>
        <span className="o-cell av-pcell av-rcell" role="cell">
          <span className="av-ptext" data-ph-mask title={prompt.text}>
            {prompt.text}
          </span>
          <span className="av-ptags">
            {prompt.tracked ? <span className="av-pill">Tracked</span> : null}
            {prompt.variants.length ? (
              <span
                className="av-pill av-pill-quiet"
                title={prompt.variants.join("\n")}
              >
                +{prompt.variants.length} similar
              </span>
            ) : null}
          </span>
        </span>
        <span className="o-cell" role="cell">
          <span
            className="av-yes"
            data-on={prompt.brandMentioned ? "" : undefined}
          >
            <span
              className="av-mark"
              data-r={prompt.brandMentioned ? "mentioned" : "absent"}
              aria-hidden
            />
            <span className={columns.sources ? undefined : "o-sr"}>
              {prompt.brandMentioned ? "Named" : "Not named"}
            </span>
          </span>
        </span>
        {columns.site ? (
          <span className="o-cell" role="cell">
            <span
              className="av-yes"
              data-on={prompt.ownDomainCited ? "" : undefined}
            >
              <span
                className="av-mark"
                data-r={prompt.ownDomainCited ? "cited" : "absent"}
                aria-hidden
              />
              {prompt.ownDomainCited ? "Cited" : "Not cited"}
            </span>
          </span>
        ) : null}
        {columns.sources ? (
          <span className="o-cell" role="cell">
            {domains.length ? (
              <span className="av-stack" title={domains.join(", ")}>
                {domains.slice(0, 3).map((domain) => (
                  <Favicon key={domain} domain={domain} />
                ))}
                <span className="av-more">
                  {prompt.sources.length}{" "}
                  {prompt.sources.length === 1 ? "page" : "pages"}
                </span>
              </span>
            ) : (
              <span className="o-nil">None</span>
            )}
          </span>
        ) : null}
        <span className="o-cell av-chev" role="cell">
          <CaretRightIcon aria-hidden data-open={expanded ? "" : undefined} />
        </span>
      </div>
      {expanded ? (
        <div className="av-cited-in av-rsources" role="row">
          <span role="cell">
            <span className="av-cited-h">
              {prompt.sources.length
                ? `What the answer cited${prompt.brandMentioned ? " · it names your brand" : ""}`
                : "The answer cited no pages. It answered from what the model already knew."}
            </span>
            {prompt.sources.length ? (
              <ul>
                {prompt.sources.map((source) => {
                  const url = safeHttpUrl(source.url);
                  return (
                    <li key={source.url}>
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer noopener">
                          <span className="av-rsrc">
                            <Favicon domain={source.domain} />
                            <span className="av-rsrc-domain">
                              {source.domain}
                            </span>
                            <span className="av-rsrc-title">
                              {source.title ?? source.url}
                            </span>
                            {source.own ? (
                              <span className="av-pill av-pill-you">Yours</span>
                            ) : null}
                          </span>
                          <ArrowSquareOutIcon aria-hidden />
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </span>
        </div>
      ) : null}
    </>
  );
}
