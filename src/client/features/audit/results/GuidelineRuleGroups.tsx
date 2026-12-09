import { useState } from "react";
import {
  CaretRightIcon,
  MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import { SectionMessage } from "@/client/components/optic";
import { RULES_BY_ID } from "@/shared/guidelines/catalog";
import {
  GuidelineFinding,
  SeverityDot,
  WhatTheGuidelinesSay,
} from "./GuidelineFinding";
import { VerdictTag } from "./GuidelineEvaluationItem";
import type { RuleGroup } from "./guideline-view-model";

const MAX_RENDERED_PAGES = 50;

/**
 * Findings grouped by rule. A rule that fails on most pages is one fix for the
 * whole site (a template, a byline policy), which the per-page list hides.
 */
export function GuidelineRuleGroups({
  groups,
  pageCount,
}: {
  groups: RuleGroup[];
  pageCount: number;
}) {
  if (groups.length === 0) {
    return (
      <SectionMessage
        icon={MagnifyingGlassMinusIcon}
        title="No findings"
        compact
        divider
      >
        No rule has findings on the pages shown.
      </SectionMessage>
    );
  }
  return (
    <ul className="fk-gl-list">
      {groups.map((group) => (
        <RuleRow key={group.ruleId} group={group} pageCount={pageCount} />
      ))}
    </ul>
  );
}

function RuleRow({
  group,
  pageCount,
}: {
  group: RuleGroup;
  pageCount: number;
}) {
  const [open, setOpen] = useState(false);
  const rule = RULES_BY_ID.get(group.ruleId);
  const affected = group.fails + group.warnings;
  const share = pageCount > 0 ? Math.min(1, affected / pageCount) : 0;
  const shown = group.entries.slice(0, MAX_RENDERED_PAGES);

  return (
    <li className="fk-gl-item" data-open={open ? "" : undefined}>
      <div className="fk-gl-row">
        <button
          type="button"
          className="fk-gl-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          <SeverityDot severity={group.severity} />
          <span className="fk-gl-main">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="fk-gl-title" data-strong="">
                {group.name}
              </span>
              <span className="fk-gl-id shrink-0">{group.ruleId}</span>
            </span>
            <span className="fk-gl-meta">
              {group.fails > 0 && `${group.fails} failing`}
              {group.fails > 0 && group.warnings > 0 && " · "}
              {group.warnings > 0 && `${group.warnings} flagged`}
            </span>
          </span>
          <span
            className="fk-gl-share"
            data-fails={group.fails > 0 ? "" : undefined}
            title={`${affected} of ${pageCount} pages`}
          >
            <i>
              <i style={{ width: `${Math.max(4, share * 100)}%` }} />
            </i>
            <span>
              {affected}/{pageCount}
            </span>
          </span>
          <CaretRightIcon className="fk-gl-caret" aria-hidden />
        </button>
      </div>

      {open && (
        <div className="fk-gl-body" data-rule="">
          {rule?.question && <p className="fk-gl-muted">{rule.question}</p>}
          {rule?.remediation && (
            <p>
              <b>How to fix: </b>
              {rule.remediation}
            </p>
          )}
          <WhatTheGuidelinesSay ruleId={group.ruleId} />
          <ul className="fk-gl-box max-h-[480px] overflow-y-auto">
            {shown.map(({ evaluation, finding }) => (
              <li
                key={`${evaluation.id}-${finding.ruleId}`}
                className="flex flex-col gap-1.5"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <VerdictTag verdict={evaluation.verdict} />
                  {evaluation.pageType === "site" ? (
                    <b>Whole site</b>
                  ) : (
                    <a
                      className="fk-cell-link truncate"
                      href={evaluation.pageUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={evaluation.pageUrl}
                    >
                      {evaluation.pageUrl.replace(/^https?:\/\//, "")}
                    </a>
                  )}
                </span>
                <GuidelineFinding finding={finding} compact />
              </li>
            ))}
            {group.entries.length > shown.length && (
              <li className="fk-gl-small">
                …and {group.entries.length - shown.length} more pages.
              </li>
            )}
          </ul>
        </div>
      )}
    </li>
  );
}
