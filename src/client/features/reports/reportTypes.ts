import {
  BinocularsIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { StarterSkill } from "@/types/schemas/agent";
import {
  reportSkillSchema,
  type ReportSkill,
} from "@/types/schemas/reportRuns";

const details = {
  [StarterSkill.SeoAudit]: {
    title: "SEO audit",
    icon: ListChecksIcon,
    description:
      "Prioritize fixes from your last crawl or a spot check of key pages.",
  },
  [StarterSkill.KeywordResearch]: {
    title: "Keyword research",
    icon: MagnifyingGlassIcon,
    description:
      "Find keywords to target and decide which pages to write or update.",
  },
  [StarterSkill.CompetitiveLandscape]: {
    title: "Competitor gaps",
    icon: BinocularsIcon,
    description:
      "See who outranks you and find topics they cover that you’ve missed.",
  },
};

export const reports = reportSkillSchema.options.map((skill) => ({
  skill,
  ...details[skill],
}));

export const reportTypeItems = reports.map(({ skill, title }) => ({
  value: skill,
  label: title,
}));

export function reportTitle(skill: ReportSkill) {
  return details[skill].title;
}
