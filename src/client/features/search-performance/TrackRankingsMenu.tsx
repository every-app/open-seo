import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChartLineIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Spinner } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { LOCATIONS } from "@/client/features/keywords/locations";
import { captureClientEvent } from "@/client/lib/posthog";
import {
  addTrackingKeywords,
  getRankTrackingConfigs,
} from "@/serverFunctions/rank-tracking";
import { MAX_TRACKED_KEYWORD_LENGTH } from "@/shared/rank-tracking";

/** Adds the given queries to one of the project's rank trackers. */
export function TrackRankingsMenu({
  projectId,
  queries,
  onAdded,
  trigger = "dock",
}: {
  projectId: string;
  queries: string[];
  onAdded?: () => void;
  /** A quiet button in the selection dock, or a secondary one in the drawer. */
  trigger?: "dock" | "button";
}) {
  const queryClient = useQueryClient();
  const configsQuery = useQuery({
    queryKey: ["rankTrackingConfigs", projectId],
    queryFn: () => getRankTrackingConfigs({ data: { projectId } }),
  });
  const configs = configsQuery.data ?? [];

  const add = useMutation({
    mutationFn: (configId: string) =>
      addTrackingKeywords({
        data: {
          projectId,
          configId,
          // One overlong query would fail the whole request.
          keywords: queries.filter(
            (query) => query.length <= MAX_TRACKED_KEYWORD_LENGTH,
          ),
        },
      }),
    onSuccess: (result, configId) => {
      captureClientEvent("rank_tracking:keywords_add", {
        source_feature: "search_performance",
        keyword_count: result.added,
      });
      for (const key of [
        "rankTrackingResults",
        "rankTrackingCostEstimate",
        "rankTrackingLatestRun",
      ]) {
        void queryClient.invalidateQueries({
          queryKey: [key, projectId, configId],
        });
      }
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingConfigSummaries", projectId],
      });
      const skipped = queries.length - result.added;
      toast.success(
        `Tracking ${result.added} new keyword${result.added === 1 ? "" : "s"}${skipped > 0 ? ` (${skipped} already tracked, too long, or over the limit)` : ""}`,
      );
      if (result.checkScheduledSoon) {
        toast.info("The scheduled check within the hour covers these keywords");
      }
      onAdded?.();
    },
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={add.isPending}
        render={
          <button
            type="button"
            className={
              trigger === "dock"
                ? "o-btn o-btn-quiet"
                : "o-btn o-btn-secondary o-sm"
            }
          />
        }
      >
        {add.isPending ? <Spinner size="xs" /> : <ChartLineIcon aria-hidden />}
        <span className={trigger === "dock" ? "o-t" : undefined}>
          Track rankings
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align={trigger === "dock" ? "center" : "end"}
        sideOffset={trigger === "dock" ? 12 : 8}
        className="w-72 p-1.5"
      >
        {configs.length === 0 ? (
          <DropdownMenuItem
            disabled={configsQuery.isLoading}
            render={
              <Link to="/p/$projectId/rank-tracking" params={{ projectId }} />
            }
          >
            {configsQuery.isLoading
              ? "Loading rank trackers…"
              : "Set up rank tracking first"}
          </DropdownMenuItem>
        ) : (
          // Base UI needs a label inside a group.
          <DropdownMenuGroup>
            <DropdownMenuLabel>Add to rank tracker</DropdownMenuLabel>
            {configs.map((config) => (
              <DropdownMenuItem
                key={config.id}
                disabled={add.isPending}
                onClick={() => add.mutate(config.id)}
              >
                <span className="truncate">
                  {config.domain} ·{" "}
                  {config.locationName ??
                    LOCATIONS[config.locationCode] ??
                    config.locationCode}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
