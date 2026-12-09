import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cannibalizationCases } from "@/db/schema";

export type CannibalizationClassification =
  | "probable_conflict"
  | "legitimate_overlap"
  | "technical_duplicate"
  | "inconclusive";

async function list(projectId: string) {
  return db
    .select()
    .from(cannibalizationCases)
    .where(eq(cannibalizationCases.projectId, projectId));
}

async function upsert(input: {
  projectId: string;
  query: string;
  classification: CannibalizationClassification;
  primaryUrl: string | null;
  notes: string;
  reviewedByUserId: string;
}) {
  const updatedAt = new Date().toISOString();
  const [row] = await db
    .insert(cannibalizationCases)
    .values({ id: crypto.randomUUID(), ...input, updatedAt })
    .onConflictDoUpdate({
      target: [cannibalizationCases.projectId, cannibalizationCases.query],
      set: {
        classification: input.classification,
        primaryUrl: input.primaryUrl,
        notes: input.notes,
        reviewedByUserId: input.reviewedByUserId,
        updatedAt,
      },
    })
    .returning();
  if (!row) throw new Error("Failed to save cannibalization review");
  return row;
}

export const CannibalizationCaseRepository = { list, upsert };
