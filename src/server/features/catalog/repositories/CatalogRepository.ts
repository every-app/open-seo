import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { catalogImports, catalogItems } from "@/db/schema";

export type CatalogItemInput = {
  productId: string;
  groupId: string | null;
  url: string;
  title: string;
  category: string;
  priceCents: number;
  currency: string;
  availability: "in_stock" | "out_of_stock" | "preorder";
  size: string | null;
  color: string | null;
  sourceUpdatedAt: string;
};

async function createImport(params: {
  id: string;
  projectId: string;
  fileName: string;
  userId: string;
  rejectedRows: number;
  items: CatalogItemInput[];
}) {
  const createdAt = new Date().toISOString();
  await db.insert(catalogImports).values({
    id: params.id,
    projectId: params.projectId,
    fileName: params.fileName,
    importedByUserId: params.userId,
    acceptedRows: params.items.length,
    rejectedRows: params.rejectedRows,
    createdAt,
  });
  try {
    // Each item is a separate statement so D1's parameter cap is respected.
    // Small atomic batches bound request size; a failed import is removed below.
    for (let offset = 0; offset < params.items.length; offset += 20) {
      const chunk = params.items.slice(offset, offset + 20);
      await runBatch((tx) =>
        chunk.map((item) =>
          tx.insert(catalogItems).values({
            id: crypto.randomUUID(),
            importId: params.id,
            projectId: params.projectId,
            ...item,
          }),
        ),
      );
    }
  } catch (error) {
    await db
      .delete(catalogImports)
      .where(
        and(
          eq(catalogImports.id, params.id),
          eq(catalogImports.projectId, params.projectId),
        ),
      );
    throw error;
  }
  await db
    .update(catalogImports)
    .set({ status: "complete" })
    .where(
      and(
        eq(catalogImports.id, params.id),
        eq(catalogImports.projectId, params.projectId),
      ),
    );
  return { id: params.id, createdAt, acceptedRows: params.items.length };
}

async function latestImport(projectId: string) {
  const [row] = await db
    .select()
    .from(catalogImports)
    .where(
      and(
        eq(catalogImports.projectId, projectId),
        eq(catalogImports.status, "complete"),
      ),
    )
    .orderBy(desc(catalogImports.createdAt), desc(catalogImports.id))
    .limit(1);
  return row ?? null;
}

async function categorySummary(projectId: string, importId: string) {
  return db
    .select({
      category: catalogItems.category,
      items: sql<number>`cast(count(*) as integer)`,
      available: sql<number>`cast(sum(case when ${catalogItems.availability} = 'in_stock' then 1 else 0 end) as integer)`,
      startingPriceCents: sql<number>`min(${catalogItems.priceCents})`,
      currency: catalogItems.currency,
    })
    .from(catalogItems)
    .where(
      and(
        eq(catalogItems.projectId, projectId),
        eq(catalogItems.importId, importId),
      ),
    )
    .groupBy(catalogItems.category, catalogItems.currency)
    .orderBy(catalogItems.category);
}

export const CatalogRepository = {
  createImport,
  latestImport,
  categorySummary,
};
