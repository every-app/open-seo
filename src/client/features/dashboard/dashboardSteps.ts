import {
  TerminalWindowIcon,
  ClipboardTextIcon,
  FolderPlusIcon,
  GlobeIcon,
  LightbulbIcon,
  SparkleIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import type { DashboardActivation } from "@/server/features/dashboard/services/DashboardService";
import type { DashboardSetupStep } from "@/types/schemas/dashboard";

export const setupSteps: {
  id: DashboardSetupStep;
  label: string;
  detail: string;
  icon: typeof GlobeIcon;
  skipLabel: string;
}[] = [
  {
    id: "competitor",
    label: "Explore a competitor",
    detail: "Find topics and links worth learning from.",
    icon: GlobeIcon,
    skipLabel: "Skip for now",
  },
  {
    id: "keywords",
    label: "Get keyword ideas",
    detail: "Start from one keyword and see what people search for.",
    icon: LightbulbIcon,
    skipLabel: "Skip for now",
  },
  {
    id: "audit",
    label: "Audit your site",
    detail: "Crawl for broken links, missing tags, and indexability problems.",
    icon: ClipboardTextIcon,
    skipLabel: "Skip for now",
  },
  {
    id: "mcp",
    label: "Connect your AI agent",
    detail: "Use OpenSEO inside Claude or your favorite agent.",
    icon: TerminalWindowIcon,
    skipLabel: "Skip for now",
  },
  {
    id: "skills",
    label: "Try OpenSEO skills",
    detail: "Give your agent repeatable SEO workflows.",
    icon: SparkleIcon,
    skipLabel: "Dismiss",
  },
  {
    id: "team",
    label: "Invite a teammate",
    detail: "Share the work, or keep things solo for now.",
    icon: UsersIcon,
    skipLabel: "Skip",
  },
  {
    id: "project",
    label: "Working on multiple websites?",
    detail:
      "Create another project, or let your AI agent set up a list of sites.",
    icon: FolderPlusIcon,
    skipLabel: "I only need one project",
  },
];

export function isAgentConnected(activation: DashboardActivation) {
  return (
    activation.mcp.authorizedAt !== null ||
    activation.mcp.firstToolCallAt !== null
  );
}

export function getVisibleSteps(
  activation: DashboardActivation,
  includeTeam: boolean,
) {
  return setupSteps.filter((step) => {
    if (step.id === "team") return includeTeam;
    if (step.id === "skills") return isAgentConnected(activation);
    return true;
  });
}

export function getStepStatus(
  activation: DashboardActivation,
  step: DashboardSetupStep,
): "done" | "skipped" | "todo" {
  const completed: Record<DashboardSetupStep, boolean> = {
    competitor: activation.competitorResearchedAt !== null,
    keywords: activation.keywordsResearchedAt !== null,
    audit: activation.hasAudit,
    mcp: isAgentConnected(activation),
    skills: activation.hasSkillReport,
    team: activation.hasTeammate,
    project: activation.hasMultipleProjects,
  };
  if (completed[step]) return "done";
  if (!activation.dismissedSteps.includes(step)) return "todo";
  return completeWhenSkipped.has(step) ? "done" : "skipped";
}

// Skipping these marks them complete, so they never wait in "saved for later".
const completeWhenSkipped = new Set<DashboardSetupStep>([
  "skills",
  "team",
  "project",
]);
