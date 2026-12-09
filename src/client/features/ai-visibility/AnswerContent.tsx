import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { sort } from "remeda";
import {
  ArrowSquareOutIcon,
  InfoIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { MARKDOWN_COMPONENTS } from "@/client/components/Markdown";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { getAiVisibilityAnswer } from "@/serverFunctions/ai-visibility";
import { safeHttpUrl } from "@/shared/safe-url";
import {
  aiBrandLabel,
  aiNoAnswerLabel,
  type AiAnswer,
  type AiBrandResult,
} from "@/shared/ai-visibility";
import { AiQueryError, aiVisibilityKey } from "./shared";
import { Favicon } from "@/client/components/optic";

/**
 * One AI model's answer: the text, with every brand it names highlighted (you
 * in the accent, competitors underlined), and beside it the brands and the
 * pages it cited.
 */
export function AnswerContent({
  projectId,
  observationId,
}: {
  projectId: string;
  observationId: string;
}) {
  const query = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "answer", observationId],
    queryFn: () =>
      getAiVisibilityAnswer({ data: { projectId, observationId } }),
    staleTime: 0,
  });
  if (query.isPending) return <AnswerGhost />;
  if (query.isError)
    return (
      <div className="av-answer-error">
        <AiQueryError
          error={query.error}
          retry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </div>
    );
  return <AnswerEvidence answer={query.data} />;
}

function AnswerEvidence({ answer }: { answer: AiAnswer }) {
  const { observation } = answer;
  const answered = observation.answerStatus === "answered";
  const brands = sort(
    observation.brands,
    (a, b) =>
      Number(b.own) - Number(a.own) ||
      Number(b.mentioned) - Number(a.mentioned) ||
      (a.firstMention ?? Infinity) - (b.firstMention ?? Infinity),
  );
  const mentioned = observation.brands.filter((brand) => brand.mentioned);
  const brandByDomain = new Map(
    observation.brands.map((brand) => [brand.domain, brand]),
  );
  // Without text there are no brands or sources to show beside it.
  const empty = !answer.answerMarkdown && !answer.answerText;
  return (
    <div className="av-answer-grid" data-single={empty ? "" : undefined}>
      <article className="av-answer" aria-label="AI answer">
        {observation.answerStatus === "no_answer" ? (
          <p className="o-notice av-notice av-notice-flat" role="status">
            <InfoIcon aria-hidden />
            <span>
              {aiNoAnswerLabel(observation.engine)}. This collection is left out
              of visibility rates.
            </span>
          </p>
        ) : null}
        {observation.error ? (
          <p
            className="o-notice av-notice av-notice-flat"
            data-tone="bad"
            role="alert"
          >
            <WarningIcon aria-hidden />
            <span>{getStandardErrorMessage(new Error(observation.error))}</span>
          </p>
        ) : null}
        {answer.truncated ? (
          <p className="o-notice av-notice av-notice-flat" role="status">
            <WarningIcon aria-hidden />
            <span>
              This answer was cut short. What it shows may be incomplete.
            </span>
          </p>
        ) : null}
        <div className="av-md" data-ph-mask>
          {answer.answerMarkdown ? (
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[highlightBrands(mentioned)]}
              components={ANSWER_COMPONENTS}
            >
              {answer.answerMarkdown}
            </ReactMarkdown>
          ) : answer.answerText ? (
            <p className="av-plain">{answer.answerText}</p>
          ) : observation.answerStatus === "no_answer" ? null : (
            <p className="av-none">
              No answer text was captured. That doesn't count against your
              brand.
            </p>
          )}
        </div>
      </article>
      {empty ? null : (
        <aside className="av-evidence" aria-label="Answer evidence">
          <section aria-labelledby="av-ans-brands">
            <h3 className="av-ev-h" id="av-ans-brands">
              Brands in this answer
              <span className="o-hint">
                {mentioned.length} of {observation.brands.length} mentioned
              </span>
            </h3>
            {brands.length ? (
              <ul className="av-ev-brands">
                {brands.map((brand) => (
                  <BrandEvidence
                    key={brand.domain}
                    brand={brand}
                    answered={answered}
                    position={
                      brand.mentioned
                        ? sort(
                            mentioned,
                            (a, b) =>
                              (a.firstMention ?? 0) - (b.firstMention ?? 0),
                          ).indexOf(brand) + 1
                        : null
                    }
                  />
                ))}
              </ul>
            ) : (
              <p className="av-ev-empty">No brand results were captured.</p>
            )}
          </section>
          <section aria-labelledby="av-ans-sources">
            <h3 className="av-ev-h" id="av-ans-sources">
              Sources
              <span className="o-hint">{answer.sources.length}</span>
            </h3>
            {answer.sources.length ? (
              <ol className="av-ev-sources">
                {answer.sources.map((source, index) => {
                  const owner = [...brandByDomain.values()].find(
                    (brand) =>
                      source.domain === brand.domain ||
                      source.domain.endsWith(`.${brand.domain}`),
                  );
                  const url = safeHttpUrl(source.url);
                  const content = (
                    <>
                      <span className="av-ev-n">{index + 1}</span>
                      <Favicon domain={source.domain} />
                      <span className="av-ev-src">
                        <span className="av-ev-title">
                          {source.title || source.url}
                        </span>
                        <span className="av-ev-domain">
                          {source.domain}
                          {owner ? (
                            <span
                              className="av-ev-owner"
                              data-own={owner.own ? "" : undefined}
                            >
                              {owner.own ? "Yours" : aiBrandLabel(owner)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {url ? (
                        <ArrowSquareOutIcon className="av-ev-ext" aria-hidden />
                      ) : null}
                    </>
                  );
                  return (
                    <li key={source.url}>
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer noopener">
                          {content}
                        </a>
                      ) : (
                        <span className="av-ev-row">{content}</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="av-ev-empty">
                The answer cited no pages. It answered from what the model
                already knew.
              </p>
            )}
          </section>
        </aside>
      )}
    </div>
  );
}

function BrandEvidence({
  brand,
  answered,
  position,
}: {
  brand: AiBrandResult;
  answered: boolean;
  position: number | null;
}) {
  const status = !answered
    ? "No answer"
    : brand.mentioned && brand.cited
      ? "Mentioned and cited"
      : brand.mentioned
        ? "Mentioned"
        : brand.cited
          ? "Cited, not mentioned"
          : "Not mentioned";
  return (
    <li
      className="av-ev-brand"
      data-own={brand.own ? "" : undefined}
      data-on={brand.mentioned ? "" : undefined}
    >
      <Favicon domain={brand.domain} />
      <span className="av-ev-name">
        {aiBrandLabel(brand)}
        {brand.own ? <span className="av-pill av-pill-you">You</span> : null}
      </span>
      <span className="av-ev-status">
        {position ? <b title="Position in this answer">#{position}</b> : null}
        {status}
      </span>
    </li>
  );
}

function AnswerGhost() {
  return (
    <div className="av-answer-grid" aria-busy>
      <div className="av-answer">
        {[92, 84, 96, 60, 0, 88, 76, 90, 40].map((width, index) =>
          width ? (
            <span
              key={index}
              className="o-ghost av-ghost-line"
              style={{ width: `${width}%` }}
            />
          ) : (
            <span key={index} className="av-ghost-gap" />
          ),
        )}
      </div>
      <div className="av-evidence">
        {[70, 56, 64, 50].map((width, index) => (
          <span
            key={index}
            className="o-ghost av-ghost-line"
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
    </div>
  );
}

type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

/**
 * A rehype plugin that wraps each brand name the answer mentions in a <mark>,
 * so you can see where you and your competitors come up while reading. It
 * leaves links and code alone.
 */
const escapeName = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");

function highlightBrands(brands: AiBrandResult[]) {
  const names = brands.flatMap((brand) =>
    [aiBrandLabel(brand), brand.domain]
      .filter((name) => name.trim().length >= 2)
      .map((name) => ({ name, own: brand.own })),
  );
  if (!names.length) return () => () => undefined;
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(${sort(names, (a, b) => b.name.length - a.name.length)
      .map((item) => escapeName(item.name))
      .join("|")})(?![\\p{L}\\p{N}_])`,
    "giu",
  );
  const ownNames = new Set(
    names.filter((item) => item.own).map((item) => item.name.toLowerCase()),
  );
  const split = (value: string): HastNode[] => {
    const out: HastNode[] = [];
    let last = 0;
    for (const match of value.matchAll(pattern)) {
      const start = match.index;
      if (start > last)
        out.push({ type: "text", value: value.slice(last, start) });
      out.push({
        type: "element",
        tagName: "mark",
        properties: {
          className: ownNames.has(match[0].toLowerCase())
            ? ["av-hl", "av-hl-own"]
            : ["av-hl"],
        },
        children: [{ type: "text", value: match[0] }],
      });
      last = start + match[0].length;
    }
    if (last < value.length)
      out.push({ type: "text", value: value.slice(last) });
    return out;
  };
  const walk = (node: HastNode) => {
    if (!node.children || node.tagName === "a" || node.tagName === "code")
      return;
    node.children = node.children.flatMap((child) => {
      if (child.type === "text" && child.value) return split(child.value);
      walk(child);
      return [child];
    });
  };
  return () => (tree: HastNode) => {
    walk(tree);
  };
}

const ANSWER_COMPONENTS = {
  ...MARKDOWN_COMPONENTS,
  // Answers mark their sources inline as [1], [2]; show those as small
  // numbered chips so they don't read as part of the sentence.
  a: ({ href, children }: { href?: string; children?: ReactNode }) => {
    const ref =
      typeof children === "string" && /^\[?(\d{1,3})\]?$/.exec(children);
    if (!ref) return MARKDOWN_COMPONENTS.a({ href, children });
    const url = safeHttpUrl(href);
    return url ? (
      <a
        className="av-cite"
        href={url}
        target="_blank"
        rel="noreferrer noopener"
        aria-label={`Source ${ref[1]}`}
      >
        {ref[1]}
      </a>
    ) : (
      <span className="av-cite">{ref[1]}</span>
    );
  },
  img: ({ alt }: { alt?: string }) => (
    <span className="av-img">{alt ? `[Image: ${alt}]` : "[Image]"}</span>
  ),
};
