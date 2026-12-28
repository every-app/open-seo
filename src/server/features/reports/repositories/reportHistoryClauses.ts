import { and, asc, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { getDatabaseProvider } from "@/db/provider";
import { reports, reportTemplates } from "@/db/schema";
import {
  REPORT_MAX_SKILL_CHARS,
  type ReportHistoryQuery,
} from "@/types/schemas/reports";

// Match the Type column. Repeated separators in a slug become one space.
function historyKind(canViewDetails: boolean) {
  let words = sql`replace(replace(${reports.skill}, '-', ' '), '_', ' ')`;
  for (let width = 1; width < REPORT_MAX_SKILL_CHARS; width *= 2) {
    words = sql`replace(${words}, '  ', ' ')`;
  }
  const skill = sql`nullif(trim(${words}), '')`;
  // Viewers see only the skill, even for templated reports.
  if (!canViewDetails) return skill;

  const template = db
    .select({ name: reportTemplates.name })
    .from(reportTemplates)
    .where(
      and(
        eq(reportTemplates.projectId, reports.projectId),
        eq(reportTemplates.id, reports.templateId),
      ),
    );
  return sql`coalesce(${template}, ${skill})`;
}

export function reportHistoryClauses(
  params: ReportHistoryQuery & { canViewDetails: boolean },
) {
  const title = sql`lower(${reports.title})`;
  const label = sql`lower(${historyKind(params.canViewDetails)})`;

  // Literal substrings avoid LIKE wildcards and D1's pattern length limit.
  const position =
    getDatabaseProvider() === "postgres" ? sql`strpos` : sql`instr`;
  const contains = (field: SQL) =>
    sql`${position}(${field}, lower(${params.search})) > 0`;
  const match = params.search
    ? or(
        contains(title),
        params.canViewDetails
          ? contains(sql`lower(${reports.summary})`)
          : undefined,
        contains(label),
      )
    : undefined;
  const order = params.dir === "asc" ? asc : desc;
  const sort = {
    title: order(title),
    kind:
      params.dir === "asc"
        ? sql`${label} asc nulls last`
        : sql`${label} desc nulls first`,
    updated: order(reports.updatedAt),
  }[params.sort];
  return { match, sort };
}
