import { useState } from "react";
import {
  CaretRightIcon,
  CheckIcon,
  NotEqualsIcon,
} from "@phosphor-icons/react";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { Section } from "@/client/features/settings/optic/layout";

interface CheckView {
  status: string;
  message: string;
  evidence: string | null;
  fixUrl: string | null;
}

interface ComparedCheckRow {
  checkId: string;
  category: string;
  openseo: CheckView | null;
  cloudflare: CheckView | null;
  agree: boolean | null;
}

const CATEGORY_LABELS: Record<string, string> = {
  discoverability: "Discoverability",
  content: "Content",
  botAccess: "Bot access",
  capabilities: "APIs, auth & agent protocols",
};

const CATEGORY_ORDER = [
  "discoverability",
  "content",
  "botAccess",
  "capabilities",
];

/** Human names for the checks; unknown ids (new Cloudflare checks) show raw. */
const CHECK_LABELS: Record<string, string> = {
  robotsTxt: "robots.txt",
  sitemap: "XML sitemap",
  linkHeaders: "Link headers",
  dnsAid: "DNS agent discovery",
  markdownNegotiation: "Markdown for agents",
  llmsTxt: "llms.txt",
  soft404: "Missing pages return 404",
  contentWithoutJs: "Content without JavaScript",
  robotsTxtAiRules: "AI crawler rules",
  contentSignals: "Content Signals",
  aiBotAccess: "AI crawlers are served",
  apiCatalog: "API catalog",
  oauthDiscovery: "OAuth discovery",
  oauthProtectedResource: "OAuth protected resource",
  authMd: "Auth.md",
  mcpServerCard: "MCP server card",
  a2aAgentCard: "A2A agent card",
  agentSkills: "Agent skills index",
  webMcp: "WebMCP",
  ard: "Agentic resource discovery",
};

const STATUS_STYLE: Record<
  string,
  { label: string; tone?: "ok" | "warn" | "bad" }
> = {
  pass: { label: "Pass", tone: "ok" },
  fail: { label: "Fail", tone: "bad" },
  not_applicable: { label: "N/A" },
  info: { label: "Info" },
  error: { label: "Not evaluated", tone: "warn" },
};

function Status({ check }: { check: CheckView | null }) {
  if (!check) return <span className="o-nil">–</span>;
  const style = STATUS_STYLE[check.status] ?? { label: check.status };
  return (
    <span className="o-ws-status" data-tone={style.tone}>
      {style.label}
    </span>
  );
}

function Detail({ engine, check }: { engine: string; check: CheckView }) {
  return (
    <div className="fk-ar-engine">
      <h4>{engine}</h4>
      <p>{check.message}</p>
      {check.evidence && (
        <p className="fk-mono fk-ar-evidence">{check.evidence}</p>
      )}
      {check.fixUrl && (
        <SafeExternalLink
          url={check.fixUrl}
          label="How to fix"
          className="fk-ar-fix"
        />
      )}
    </div>
  );
}

export function AgentReadinessChecks({
  checks,
}: {
  checks: ComparedCheckRow[];
}) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <>
      {CATEGORY_ORDER.map((category) => {
        const rows = checks.filter((check) => check.category === category);
        if (rows.length === 0) return null;
        return (
          <Section
            key={category}
            title={CATEGORY_LABELS[category] ?? category}
            count={rows.length}
            flush
          >
            <div className="fk-ar-checks" role="table">
              <div className="fk-ar-head" role="row">
                <span role="columnheader">Check</span>
                <span role="columnheader">OpenSEO</span>
                <span role="columnheader">Cloudflare</span>
                <span
                  role="columnheader"
                  title="Whether both engines reached the same verdict"
                >
                  Agree
                </span>
              </div>
              {rows.map((row) => {
                const isOpen = open === row.checkId;
                return (
                  <div
                    key={row.checkId}
                    className="fk-ar-check"
                    data-open={isOpen ? "" : undefined}
                    role="rowgroup"
                  >
                    <button
                      type="button"
                      role="row"
                      className="fk-ar-row"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : row.checkId)}
                    >
                      <span role="cell" className="fk-ar-name">
                        <CaretRightIcon aria-hidden />
                        {CHECK_LABELS[row.checkId] ?? row.checkId}
                      </span>
                      <span role="cell">
                        <Status check={row.openseo} />
                      </span>
                      <span role="cell">
                        <Status check={row.cloudflare} />
                      </span>
                      <span role="cell">
                        {row.agree === null ? (
                          <span className="o-nil">–</span>
                        ) : row.agree ? (
                          <CheckIcon
                            className="fk-ar-agree"
                            aria-label="The engines agree"
                          />
                        ) : (
                          <span title="The engines disagree">
                            <NotEqualsIcon
                              className="fk-ar-differ"
                              aria-label="The engines disagree"
                            />
                          </span>
                        )}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="fk-ar-detail">
                        {row.openseo && (
                          <Detail engine="OpenSEO" check={row.openseo} />
                        )}
                        {row.cloudflare && (
                          <Detail engine="Cloudflare" check={row.cloudflare} />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        );
      })}
    </>
  );
}
