import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { projects } from "./app.schema";

const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const catalogImports = pgTable(
  "catalog_imports",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    importedByUserId: text("imported_by_user_id").notNull(),
    acceptedRows: integer("accepted_rows").notNull(),
    rejectedRows: integer("rejected_rows").notNull(),
    status: text("status", { enum: ["importing", "complete"] })
      .notNull()
      .default("importing"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    index("catalog_imports_project_created_idx").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);

export const catalogItems = pgTable(
  "catalog_items",
  {
    id: text("id").primaryKey(),
    importId: text("import_id")
      .notNull()
      .references(() => catalogImports.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    groupId: text("group_id"),
    url: text("url").notNull(),
    title: text("title").notNull(),
    category: text("category").notNull(),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull(),
    availability: text("availability", {
      enum: ["in_stock", "out_of_stock", "preorder"],
    }).notNull(),
    size: text("size"),
    color: text("color"),
    sourceUpdatedAt: text("source_updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("catalog_items_import_product_idx").on(
      table.importId,
      table.productId,
    ),
    index("catalog_items_project_category_idx").on(
      table.projectId,
      table.category,
    ),
  ],
);
