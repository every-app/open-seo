import { eq } from "drizzle-orm";
import { db } from "@/db";
import { reportBranding } from "@/db/schema";
import {
  reportBrandingSchema,
  type ReportBranding,
} from "@/types/schemas/reportBranding";

export const ReportBrandingRepository = {
  async get(organizationId: string) {
    const [row] = await db
      .select()
      .from(reportBranding)
      .where(eq(reportBranding.organizationId, organizationId));
    return row ? reportBrandingSchema.parse(row) : null;
  },

  async save(organizationId: string, branding: ReportBranding | null) {
    if (!branding) {
      await db
        .delete(reportBranding)
        .where(eq(reportBranding.organizationId, organizationId));
      return;
    }
    const values = { ...branding, updatedAt: new Date().toISOString() };
    await db
      .insert(reportBranding)
      .values({ ...values, organizationId })
      .onConflictDoUpdate({
        target: reportBranding.organizationId,
        set: values,
      });
  },
};
