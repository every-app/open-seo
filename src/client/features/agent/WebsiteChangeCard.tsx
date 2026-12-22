import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Spinner } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import {
  decideWebsiteChange,
  getWebsiteChange,
} from "@/serverFunctions/websites";
import { WebsiteChangeStatus } from "@/shared/websites";
import { ApprovalCard } from "./ApprovalCard";

/** A change the agent suggested, with where it stands now. */
export default function WebsiteChangeCard({
  projectId,
  id,
}: {
  projectId: string;
  id: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = ["websiteChange", projectId, id];
  const query = useQuery({
    queryKey,
    queryFn: () => getWebsiteChange({ data: { projectId, id } }),
    // Another tab, or this one before a reload, may be applying it.
    refetchInterval: ({ state }) =>
      state.data?.status === WebsiteChangeStatus.Applying ? 2000 : false,
  });
  const decide = useMutation({
    mutationFn: (approve: boolean) =>
      decideWebsiteChange({ data: { projectId, id, approve } }),
    onSettled: (change) =>
      change
        ? queryClient.setQueryData(queryKey, change)
        : // The answer may be lost while the change still goes through.
          queryClient.invalidateQueries({ queryKey }),
  });
  if (query.isPending)
    return (
      <div className="agent-approval agent-approval-loading">
        <Spinner label="Loading the suggested change…" />
      </div>
    );
  if (!query.data)
    return (
      <QueryError
        fallback="Couldn't load the suggested change."
        onRetry={() => void query.refetch()}
      />
    );
  const chosen = decide.variables
    ? WebsiteChangeStatus.Applying
    : WebsiteChangeStatus.Declined;
  return (
    <ApprovalCard
      change={query.data}
      status={decide.isPending ? chosen : query.data.status}
      decide={decide.mutate}
    />
  );
}
