import { createFileRoute } from "@tanstack/react-router";
import { LinkIcon, ListPlusIcon, ChatsIcon } from "@phosphor-icons/react";
import { z } from "zod";
import { PromptResearchPage } from "@/client/features/ai-visibility/PromptResearchPage";
import { PlanGate } from "@/client/features/billing/PlanGate";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute(
  "/_app/p/$projectId/ai-visibility/research",
)({
  head: () => pageHead("Prompt Research"),
  validateSearch: z.object({ q: z.string().trim().max(100).optional() }),
  component: AiResearchRoute,
});

const PROMPT_RESEARCH_FEATURES = [
  {
    icon: ChatsIcon,
    title: "Questions about your market",
    body: "Generate relevant questions about your topic and check them in ChatGPT.",
  },
  {
    icon: LinkIcon,
    title: "Who gets cited",
    body: "See which sites ChatGPT cited when it answered, and whether yours is one of them.",
  },
  {
    icon: ListPlusIcon,
    title: "Track the ones that matter",
    body: "Pick the questions worth watching and add them to Prompt Tracking in one step.",
  },
];

function AiResearchRoute() {
  const { projectId } = Route.useParams();
  const { q } = Route.useSearch();
  return (
    <PlanGate
      projectId={projectId}
      feature="Prompt Research"
      description="Generate prompts about your market and see which sites ChatGPT cites."
      features={PROMPT_RESEARCH_FEATURES}
    >
      <PromptResearchPage key={projectId} projectId={projectId} keyword={q} />
    </PlanGate>
  );
}
