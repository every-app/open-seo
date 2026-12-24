import { skipToken, useQuery } from "@tanstack/react-query";
import { getAgentAccess } from "@/serverFunctions/agent";

export function useAgentAccess(projectId: string | undefined) {
  return useQuery({
    queryKey: ["agentAccess", projectId],
    queryFn: projectId
      ? () => getAgentAccess({ data: { projectId } })
      : skipToken,
    staleTime: 0,
    retry: false,
  });
}
