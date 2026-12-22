import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import process from "node:process";
import { blockingProblems, concurrentIndexes } from "./pg-migration-statements";

// Earlier migrations already ran in production.
const FIRST_CHECKED = 70;

const files = readdirSync("drizzle/pg")
  .filter((name) => name.endsWith(".sql"))
  .filter((name) => Number(name.split("_")[0]) >= FIRST_CHECKED)
  .map((name) => `drizzle/pg/${name}`);

let failed = false;
for (const file of files) {
  const statements = readFileSync(file, "utf8").split(
    "--> statement-breakpoint",
  );
  const problems = blockingProblems(statements);
  try {
    concurrentIndexes(statements);
  } catch (error) {
    problems.push(String(error));
  }
  for (const problem of problems) console.error(`${file}: ${problem}`);
  failed ||= problems.length > 0;
}
if (files.length > 0) {
  const squawk = spawnSync("squawk", files, { stdio: "inherit" });
  if (squawk.error) throw squawk.error;
  failed ||= squawk.status !== 0;
}
if (failed) {
  console.error(
    'See "Writing a Postgres migration" in docs/maintainers/production-deployment.md.',
  );
  process.exit(1);
}
console.log(
  `Checked ${files.length} new Postgres migrations. Found nothing known to block the live app.`,
);
