import {
  CaretDownIcon,
  ChartBarIcon,
  ChartLineUpIcon,
  ChatCircleDotsIcon,
  FileTextIcon,
  GlobeHemisphereWestIcon,
  LinkIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  ScanIcon,
  SlidersHorizontalIcon,
  SparkleIcon,
  TreeStructureIcon,
  type Icon,
} from "@phosphor-icons/react";
import { Btn, btnClass } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { StarterSkill } from "@/types/schemas/agent";

const skills: Record<StarterSkill, { label: string; icon: Icon }> = {
  [StarterSkill.AiPromptResearch]: {
    label: "AI Prompt Research",
    icon: ChatCircleDotsIcon,
  },
  [StarterSkill.AiVisibilityAudit]: {
    label: "AI Visibility Audit",
    icon: SparkleIcon,
  },
  [StarterSkill.CompetitiveLandscape]: {
    label: "Competitive Landscape",
    icon: GlobeHemisphereWestIcon,
  },
  [StarterSkill.CompetitorAnalysis]: {
    label: "Competitor Analysis",
    icon: ChartBarIcon,
  },
  [StarterSkill.KeywordClustering]: {
    label: "Keyword Clustering",
    icon: TreeStructureIcon,
  },
  [StarterSkill.KeywordResearch]: {
    label: "Keyword Research",
    icon: MagnifyingGlassIcon,
  },
  [StarterSkill.LinkProspecting]: { label: "Link Prospecting", icon: LinkIcon },
  [StarterSkill.LocalSeo]: { label: "Local SEO", icon: MapPinIcon },
  [StarterSkill.SeoAudit]: { label: "SEO Audit", icon: ScanIcon },
  [StarterSkill.SeoCoach]: { label: "SEO Coach", icon: ChartLineUpIcon },
  [StarterSkill.ProjectSetup]: {
    label: "SEO Project Setup",
    icon: SlidersHorizontalIcon,
  },
  [StarterSkill.SeoReport]: { label: "SEO Report", icon: FileTextIcon },
};

const shortcuts = [
  StarterSkill.KeywordResearch,
  StarterSkill.SeoAudit,
  StarterSkill.SeoCoach,
  StarterSkill.CompetitiveLandscape,
];

export function SkillOptions({
  disabled,
  run,
}: {
  disabled: boolean;
  run: (skill: StarterSkill, label: string) => void;
}) {
  return (
    <div className="agent-starters" role="group" aria-label="Skills">
      {shortcuts.map((skill) => {
        const { label, icon: Icon } = skills[skill];
        return (
          <Btn
            key={skill}
            disabled={disabled}
            icon={<Icon />}
            aria-label={label}
            onClick={() => run(skill, label)}
          >
            {skill === StarterSkill.KeywordResearch ? (
              <>
                <span className="agent-skill-full">{label}</span>
                <span className="agent-skill-short">Keywords</span>
              </>
            ) : (
              label
            )}
          </Btn>
        );
      })}
      <DropdownMenu>
        <DropdownMenuTrigger className={btnClass()} disabled={disabled}>
          All skills <CaretDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          side="top"
          className="agent-skill-menu"
        >
          {Object.values(StarterSkill).map((skill) => {
            const { label, icon: Icon } = skills[skill];
            return (
              <DropdownMenuItem key={skill} onClick={() => run(skill, label)}>
                <Icon /> {label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function SkillCard({
  skill,
  picked = false,
}: {
  skill: StarterSkill;
  picked?: boolean;
}) {
  const { label, icon: Icon } = skills[skill];
  return (
    <div className="agent-skill-card" data-picked={picked || undefined}>
      <span className="agent-skill-icon">
        <Icon size={24} weight="duotone" />
      </span>
      <div>
        <div className="agent-skill-label">
          {picked ? "Skill" : "Agent used"}
        </div>
        <div>{label}</div>
      </div>
    </div>
  );
}
