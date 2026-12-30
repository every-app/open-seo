import { requireOrgPermission } from "@/server/auth/org-gate";
import type { ReportBranding } from "@/types/schemas/reportBranding";
import { ReportBrandingRepository } from "../repositories/ReportBrandingRepository";

export const ReportBrandingService = {
  get: (organizationId: string) => ReportBrandingRepository.get(organizationId),
  save(
    context: { organizationId: string; role: string },
    branding: ReportBranding | null,
  ) {
    requireOrgPermission(context, { organization: ["update"] });
    return ReportBrandingRepository.save(context.organizationId, branding);
  },
};
