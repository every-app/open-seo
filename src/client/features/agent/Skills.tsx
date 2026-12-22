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
import { StarterSkill, skillLabels, type Turn } from "@/types/schemas/agent";

const icons: Record<StarterSkill, Icon> = {
  [StarterSkill.AiPromptResearch]: ChatCircleDotsIcon,
  [StarterSkill.AiVisibilityAudit]: SparkleIcon,
  [StarterSkill.CompetitiveLandscape]: GlobeHemisphereWestIcon,
  [StarterSkill.CompetitorAnalysis]: ChartBarIcon,
  [StarterSkill.KeywordClustering]: TreeStructureIcon,
  [StarterSkill.KeywordResearch]: MagnifyingGlassIcon,
  [StarterSkill.LinkProspecting]: LinkIcon,
  [StarterSkill.LocalSeo]: MapPinIcon,
  [StarterSkill.SeoAudit]: ScanIcon,
  [StarterSkill.SeoCoach]: ChartLineUpIcon,
  [StarterSkill.ProjectSetup]: SlidersHorizontalIcon,
  [StarterSkill.SeoReport]: FileTextIcon,
};

const shortcuts = [
  StarterSkill.KeywordResearch,
  StarterSkill.SeoAudit,
  StarterSkill.SeoCoach,
  StarterSkill.CompetitiveLandscape,
];

export function SkillOptions({
  lastTurn,
  disabled,
  run,
}: {
  lastTurn?: Turn;
  disabled: boolean;
  run: (skill: StarterSkill, label: string) => void;
}) {
  const recommended = lastTurn?.activity.find(
    (item) => item.recommendedSkill,
  )?.recommendedSkill;
  const visible = recommended
    ? [recommended, ...shortcuts.filter((s) => s !== recommended)].slice(
        0,
        shortcuts.length,
      )
    : shortcuts;
  return (
    <div
      data-recommended={recommended}
      className="agent-starters"
      role="group"
      aria-label="Skills"
    >
      {visible.map((skill) => {
        const Icon = icons[skill];
        const label = skillLabels[skill];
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
            const Icon = icons[skill];
            const label = skillLabels[skill];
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
  const Icon = icons[skill];
  const label = skillLabels[skill];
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
