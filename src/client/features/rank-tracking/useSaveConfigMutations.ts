import { useState } from "react";
import { getErrorCode } from "@/client/lib/error-messages";
import { toast } from "sonner";
import { useMutation } from "@tanstack/react-query";
import {
  addTrackingKeywords,
  createRankTrackingConfig,
  updateRankTrackingConfig,
} from "@/serverFunctions/rank-tracking";
import { saveLocations } from "./saveLocations";
import { formatLocationLabel } from "@/shared/keyword-locations";
import { plural } from "./optic/positions";
import { captureClientEvent } from "@/client/lib/posthog";
import { keywordLimitMessage } from "@/shared/rank-tracking";
import type {
  RankCheckScheduleTime,
  RankTrackingConfig,
} from "@/types/schemas/rank-tracking";

export type SaveConfigInput = {
  domain: string;
  devices: "both" | "desktop" | "mobile";
  serpDepth: number;
  locationCode: number;
  languageCode: string;
  targetingMode: "national" | "local";
  locationNames: string[];
  schedule: RankTrackingConfig["scheduleInterval"];
  scheduleTime: RankCheckScheduleTime | undefined;
  copyKeywordsFromConfigId?: string;
};

function commonFields(input: SaveConfigInput) {
  return {
    domain: input.domain,
    devices: input.devices,
    serpDepth: input.serpDepth,
    locationCode: input.locationCode,
    languageCode: input.languageCode,
    scheduleInterval: input.schedule,
    scheduleTime: input.scheduleTime,
  };
}

function warnKeywordLimit(
  locationName: string | null,
  overLimit: { notAdded: number; limit: number } | undefined,
) {
  if (!overLimit) return;
  const location = locationName
    ? ` in ${formatLocationLabel(locationName, 2)}`
    : "";
  toast.warning(
    `${plural(overLimit.notAdded, "keyword")} not added${location}. ${keywordLimitMessage(overLimit.limit)}`,
  );
}

export function useSaveConfigMutations(input: {
  projectId: string;
  existingConfig?: RankTrackingConfig | null;
  isAddLocation?: boolean;
  onCreated: (
    configs: RankTrackingConfig[],
    meta: { copiedFromSource: boolean },
  ) => void;
  onUpdated: () => void;
}) {
  const { projectId, existingConfig, isAddLocation, onCreated, onUpdated } =
    input;

  const createMutation = useMutation({
    mutationFn: (fields: SaveConfigInput) => {
      const locations =
        fields.targetingMode === "local" ? fields.locationNames : [undefined];
      return saveLocations(
        locations.map((locationName) => ({ locationName })),
        ({ locationName }) =>
          createRankTrackingConfig({
            data: {
              projectId,
              ...commonFields(fields),
              locationName,
              copyKeywordsFromConfigId: fields.copyKeywordsFromConfigId,
            },
          }),
        "Some locations couldn't be added",
      );
    },
    onSuccess: (results, fields) => {
      const copiedFromSource = Boolean(fields.copyKeywordsFromConfigId);
      for (const result of results) {
        captureClientEvent("rank_tracking:config_create");
        warnKeywordLimit(result.locationName, result.overLimit);
      }
      const [first] = results;
      if (results.length > 1) {
        toast.success(`${results.length} locations added`);
      } else if (copiedFromSource && first.copiedKeywords > 0) {
        toast.success(
          `Location added with ${plural(first.copiedKeywords, "keyword")}`,
        );
      } else if (isAddLocation) {
        toast.success("Location added");
      } else {
        toast.success("Domain added for rank tracking");
      }
      if (results.some((result) => result.checkScheduledSoon)) {
        toast.info("The scheduled check within the hour covers these keywords");
      }
      onCreated(results, { copiedFromSource });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (fields: SaveConfigInput) =>
      updateRankTrackingConfig({
        data: {
          projectId,
          configId: existingConfig!.id,
          domain: fields.domain,
          devices: fields.devices,
          serpDepth: fields.serpDepth,
          scheduleInterval: fields.schedule,
          scheduleTime: fields.scheduleTime,
        },
      }),
    onSuccess: () => {
      captureClientEvent("rank_tracking:config_update");
      toast.success("Configuration updated");
      onUpdated();
    },
  });

  return { createMutation, updateMutation };
}

export function useSaveSuggestedKeywords(
  projectId: string,
  configs: RankTrackingConfig[],
  onDone: (configId: string) => void,
) {
  const [retry, setRetry] = useState<RankTrackingConfig[]>([]);
  const targets = retry.length ? retry : configs;
  const addMutation = useMutation({
    mutationFn: (keywords: string[]) =>
      saveLocations(
        targets,
        async (config) => {
          const { added, overLimit } = await addTrackingKeywords({
            data: { projectId, configId: config.id, keywords },
          });
          warnKeywordLimit(config.locationName, overLimit);
          return { config, added, overLimit };
        },
        "Couldn't add keywords to some locations",
      ),
    onError: (error) => {
      captureClientEvent("rank_tracking:keyword_suggestions_save", {
        outcome: "error",
        error_code: getErrorCode(error) ?? "UNKNOWN",
      });
    },
    onSuccess: (results) => {
      const saved = new Set(results.map((result) => result.config));
      if (saved.size < targets.length) {
        setRetry(targets.filter((config) => !saved.has(config)));
        return;
      }
      captureClientEvent("rank_tracking:keyword_suggestions_save", {
        outcome: "success",
      });
      if (results.length > 1 && !results.some((result) => result.overLimit)) {
        toast.success(`Added keywords to ${results.length} locations`);
      } else if (results.length === 1 && results[0].added > 0) {
        toast.success(
          `Added ${plural(results[0].added, "keyword")} for tracking`,
        );
      }
      onDone(results[0].config.id);
    },
  });
  // Skipping after a partial save should open a tracker that got the keywords.
  const createdConfigId = configs.find((config) => !retry.includes(config))?.id;
  return { addMutation, retry, locationCount: configs.length, createdConfigId };
}
