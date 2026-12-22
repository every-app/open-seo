import { pageHead } from "@/client/lib/pageHead";
import agentCss from "@/client/features/agent/agent.css?url";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AgentPage } from "@/client/features/agent/AgentPage";

declare module "@tanstack/react-router" {
  interface HistoryState {
    agentRequest?: { projectId: string; text: string };
  }
}

export const Route = createFileRoute("/_app/agent")({
  head: () => ({
    ...pageHead("Agent"),
    links: [{ rel: "stylesheet", href: agentCss }],
  }),
  validateSearch: z.object({
    project: z.string().optional(),
  }),
  component: AgentRoute,
});

function AgentRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <AgentPage
      {...search}
      open={(project) => void navigate({ search: { project } })}
    />
  );
}
