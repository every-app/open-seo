import { z } from "zod";
import { StarterSkill } from "./agent";

export const reportSkillSchema = z.enum([
  StarterSkill.SeoAudit,
  StarterSkill.KeywordResearch,
  StarterSkill.CompetitiveLandscape,
]);
export type ReportSkill = z.infer<typeof reportSkillSchema>;
export const REPORT_MAX_EXPLANATION_CHARS = 300;

export function reportRunLimit(free: boolean) {
  return free ? 1 : 5;
}

const tasks: Record<ReportSkill, string> = {
  [StarterSkill.SeoAudit]:
    "Audit the site for technical and on-page SEO issues. Prioritize fixes and give examples with page URLs.",
  [StarterSkill.KeywordResearch]:
    "Find promising keywords for the site's products or services. Group them by intent and recommend pages to write or improve.",
  [StarterSkill.CompetitiveLandscape]:
    "Identify our top organic search competitors and the topics they rank for that we miss. Recommend where to compete first.",
};

export function reportPrompt(skill: ReportSkill, domain: string) {
  return `For ${domain}, run the ${skill} skill. ${tasks[skill]} Save a new private report with a distinct title. Omit reportId. Don't publish it, replace existing reports or change any other project data.`;
}
