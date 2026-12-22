import { getTableColumns, sql, type Column, type Table } from "drizzle-orm";
import { mapValues } from "remeda";
import { getDatabaseProvider } from "./provider";

/**
 * How many rows one INSERT into `table` may carry. D1 allows 100 bound
 * parameters per statement and sends a batch's statements together, so small
 * statements cost it nothing. Postgres sends each statement on its own, so
 * there every extra statement is another round trip.
 */
export function rowsPerInsert(table: Table): number {
  if (getDatabaseProvider() === "postgres") return 500;
  return Math.max(
    1,
    Math.floor(100 / Object.keys(getTableColumns(table)).length),
  );
}

/**
 * The `set` of a multi-row upsert: each given column takes the value of the
 * row that conflicted. Postgres rejects a statement that upserts one row
 * twice, so rows must be unique on the conflict target.
 */
export function excludedValues<T extends Record<string, Column>>(columns: T) {
  return mapValues(
    columns,
    (column) => sql`excluded.${sql.identifier(column.name)}`,
  );
}
