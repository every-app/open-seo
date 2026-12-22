import { expect, it } from "vitest";
import { blockingProblems, concurrentIndexes } from "./pg-migration-statements";

const index = 'CREATE UNIQUE INDEX CONCURRENTLY "a_idx" ON "a" ("b");';

it("finds the indexes to build outside a transaction", () => {
  const commented = `-- why\n${index}`;
  expect(concurrentIndexes([commented, "\n"])).toEqual([
    { name: '"a_idx"', statement: commented },
  ]);
  expect(
    concurrentIndexes(['-- not CONCURRENTLY\nCREATE INDEX "a" ON "a" ("b");']),
  ).toBeNull();
});

it("rejects anything that shares a file with a concurrent index", () => {
  const other = 'ALTER TABLE "a" ADD COLUMN "c" text;';
  expect(() => concurrentIndexes([index, other])).toThrow(other);
  expect(() => concurrentIndexes([`${index}\n${other}`])).toThrow(other);
});

it("asks for a reason when a migration changes rows", () => {
  const update = "UPDATE a SET b = 1;";
  expect(blockingProblems([`/* backfill */ ${update}`])).toHaveLength(1);
  expect(
    blockingProblems([
      `-- row-change-ok: 40 rows\n${update}`,
      'ALTER TABLE "a" ADD CONSTRAINT "f" FOREIGN KEY ("b") REFERENCES "c"("id") ON DELETE cascade ON UPDATE no action;',
    ]),
  ).toEqual([]);
});

it("keeps a constraint scan away from changes that hold locks", () => {
  const validate = 'ALTER TABLE "a" VALIDATE CONSTRAINT "f";';
  const addColumn = 'ALTER TABLE "a" ADD COLUMN "c" text;';
  expect(blockingProblems([addColumn, validate])).toHaveLength(1);
  expect(
    blockingProblems([
      'ALTER TABLE "a" ADD COLUMN "c" text, VALIDATE CONSTRAINT "f";',
    ]),
  ).toHaveLength(1);
  expect(blockingProblems([validate, validate])).toEqual([]);
});

it("refuses to skip a slow change on a large table", () => {
  const skip = "-- squawk-ignore require-concurrent-index-creation\n";
  const build = (table: string) => `CREATE INDEX "i" ON "${table}" ("b");`;
  expect(blockingProblems([skip + build("audit_pages")])).toHaveLength(1);
  expect(blockingProblems([skip + build("small")])).toEqual([]);
  expect(
    blockingProblems([
      '-- squawk-ignore ban-drop-constraint, adding-serial-primary-key-field\nALTER TABLE "audit_pages" ADD PRIMARY KEY ("id");',
    ]),
  ).toHaveLength(1);
  expect(
    blockingProblems([
      '-- squawk-ignore ban-drop-column\nALTER TABLE "audit_pages" DROP COLUMN "b";',
    ]),
  ).toEqual([]);
});
