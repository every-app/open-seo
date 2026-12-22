// Tables where a scan, rewrite or index build takes long enough to be an outage.
// Add a table here once it passes about a million rows.
const LARGE_TABLES =
  /\b(?:ai_matches|ai_observations|ai_sources|audit_issues|audit_pages|keyword_metrics|local_rank_results|rank_snapshots)\b/i;
// The only rules a comment may skip for those tables. These changes are quick at
// any size, SET NOT NULL only once a check on the column has been validated.
const QUICK =
  "(?:adding-not-nullable-field|adding-required-field|ban-drop-column|ban-drop-constraint|ban-drop-not-null|ban-drop-table|renaming-column|renaming-table)";
const SKIPS_SLOW_CHANGE = new RegExp(
  `row-change-ok|squawk-ignore(?!\\s+${QUICK}(?:\\s*,\\s*${QUICK})*\\s*(?:\\*/|$))`,
  "im",
);

const withoutComments = (statement: string) =>
  statement
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--.*$/gm, "")
    .trim();

/**
 * The indexes a migration builds with CREATE INDEX CONCURRENTLY, or null for an
 * ordinary migration. These builds can't run inside a transaction, so a
 * migration that has one may hold nothing else.
 */
export function concurrentIndexes(statements: string[]) {
  const code = statements.filter(withoutComments);
  if (!code.some((it) => /\bCONCURRENTLY\b/i.test(withoutComments(it))))
    return null;
  return code.map((statement) => {
    const name =
      /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\s+(?:IF\s+NOT\s+EXISTS\s+)?("[^"]+")[^;]*;?$/i.exec(
        withoutComments(statement),
      )?.[1];
    if (!name)
      throw new Error(
        `A migration that builds an index CONCURRENTLY may hold nothing else, one statement per breakpoint. Move this to its own migration: ${statement}`,
      );
    return { name, statement };
  });
}

/** Ways a migration would block the live app that Squawk doesn't report. */
export function blockingProblems(statements: string[]) {
  const problems = statements
    .filter(
      (statement) =>
        /(?:^|;)\s*(?:UPDATE|DELETE|INSERT|MERGE|TRUNCATE|WITH|DO)\b/i.test(
          withoutComments(statement),
        ) && !/--\s*row-change-ok:\s*\S/.test(statement),
    )
    .map(
      (statement) =>
        `This locks every row it changes until the migration finishes. Change a large table in batches outside the migration. If few rows change, add "-- row-change-ok: <why>" above it: ${statement.trim()}`,
    );

  const code = statements
    .flatMap((statement) => withoutComments(statement).split(";"))
    .filter((statement) => statement.trim());
  const hasValidation = code.some((statement) =>
    /\bVALIDATE\s+CONSTRAINT\b/i.test(statement),
  );
  const onlyValidation = code.every((statement) =>
    /^\s*ALTER\s+TABLE\s+\S+\s+VALIDATE\s+CONSTRAINT\s+\S+\s*$/i.test(
      statement,
    ),
  );
  if (hasValidation && !onlyValidation)
    problems.push(
      "VALIDATE CONSTRAINT reads the whole table, and the other changes here keep their locks until it finishes. Put it in its own migration, as ALTER TABLE ... VALIDATE CONSTRAINT ... and nothing else.",
    );

  if (
    code.some((statement) => LARGE_TABLES.test(statement)) &&
    statements.some((statement) => SKIPS_SLOW_CHANGE.test(statement))
  )
    problems.push(
      "This names one of the largest tables, where a slow change can't be skipped with a comment. Use the safe way, or move the skipped change to its own migration if it is for a small table.",
    );
  return problems;
}
