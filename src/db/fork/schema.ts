import type { Table } from "drizzle-orm";
import * as d1 from "./d1/schema";
import * as postgres from "./pg/schema";
import { getDatabaseProvider } from "../provider";

// The provider-aware barrel for the tables a fork adds (src/db/fork). It is
// the fork's ../schema: repositories a fork writes take their tables from here,
// `const { myTable } = fork;`, so they are written once for both backends.
//
// Compare both directions so a missing table, column or incompatible read or
// write type fails compilation. pnpm db:check compares SQL definitions.
type MatchingSchema<S> = {
  [K in keyof S]: S[K] extends Table
    ? Pick<S[K], "$inferSelect" | "$inferInsert">
    : unknown;
};
const schemas = { d1, postgres } satisfies {
  d1: MatchingSchema<typeof postgres>;
  postgres: MatchingSchema<typeof d1>;
};

export const fork = schemas[getDatabaseProvider()] as typeof d1;
