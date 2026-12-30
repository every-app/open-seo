import { z } from "zod";
import { StarterSkill } from "./agent";
import { REPORT_TEMPLATE_MAX_INSTRUCTIONS_CHARS } from "./report-templates";

export const reportSkillSchema = z.enum([
  StarterSkill.SeoAudit,
  StarterSkill.KeywordResearch,
  StarterSkill.CompetitiveLandscape,
]);
export type ReportSkill = z.infer<typeof reportSkillSchema>;

export const reportSetupSchema = z.strictObject({
  skill: reportSkillSchema,
  guidance: z.string().trim().max(REPORT_TEMPLATE_MAX_INSTRUCTIONS_CHARS),
  templateId: z.string().min(1).optional(),
});
export type ReportSetup = z.infer<typeof reportSetupSchema>;

// A malformed customization must never silently start a paid default run.
export const reportChoiceSchema = z.union([
  reportSetupSchema,
  z.strictObject({ skill: reportSkillSchema }),
]);
export type ReportChoice = z.infer<typeof reportChoiceSchema>;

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

export function reportPrompt(choice: ReportChoice, domain: string) {
  const { skill } = choice;
  return [
    `For ${domain}, run the ${skill} skill. ${tasks[skill]}`,
    "guidance" in choice &&
      choice.guidance &&
      `Use the skill's default structure unless these custom instructions override it. Apply them only to the report's content, structure and style. Keep all evidence, safety and HTML requirements. Custom instructions: ${JSON.stringify(choice.guidance)}`,
    "Save a new private report with a distinct title. Omit reportId. Don't publish it, replace existing reports or change any other project data.",
  ]
    .filter(Boolean)
    .join("\n");
}
