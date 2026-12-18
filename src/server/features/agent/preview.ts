import { z } from "zod";
import { aiScope } from "@/server/features/ai-visibility/services/aiVisibilityConfiguration";
import { estimateCost } from "@/server/features/ai-visibility/services/aiVisibilityCost";
import { getSerpPricing, quoteRankCheck } from "@/server/lib/serp-provider";
import { requireConfiguration } from "@/server/features/ai-visibility/services/aiVisibilityMutation";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { AI_ENGINE_LABELS } from "@/shared/ai-visibility";
import {
  createRankTrackerTool,
  resolveRankTrackerInput,
} from "@/server/mcp/tools/create-rank-tracker";
import type { EnsuredProject } from "@/middleware/ensure-user/types";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import type { ReviewedState } from "@/server/mcp/context";
import { AppError } from "@/server/lib/errors";
import {
  estimateScheduledRankCheckCredits,
  isScheduledRankTrackingInterval,
} from "@/shared/rank-tracking";
import { getValidatedConfig } from "@/server/features/rank-tracking/services/RankTrackingKeywordService";
import { ReportService } from "@/server/features/reports/services/ReportService";
import {
  LOCATION_OPTIONS,
  SERP_LANGUAGE_OPTIONS,
} from "@/shared/keyword-locations";
import { PROJECT_CONTEXT_SECTION_LABELS } from "@/types/schemas/projectContext";
import { scheduleTimeSchema } from "@/types/schemas/schedule-time";
import type { ActionPreview } from "@/types/schemas/agent";
import type { PendingAction } from "./AgentRepository";

type Field = ActionPreview["fields"][number];
const labels: Record<string, string> = {
  ...PROJECT_CONTEXT_SECTION_LABELS,
  scheduleInterval: "Schedule",
  serpDepth: "Search depth",
  locationCode: "Market",
  languageCode: "Language",
  maxCostCredits: "Credit limit",
  maxEstimatedScheduledCheckCredits: "Credit limit per check",
  maxEstimatedCostCredits: "Credit limit",
  maxCostUsd: "Spending limit",
  html: "Document",
};

function labelFor(key: string) {
  if (Object.hasOwn(labels, key)) return labels[key];
  const words = key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .toLowerCase();
  return (words.charAt(0).toUpperCase() + words.slice(1)).replace(
    /\b(urls?|ids?|ai|seo|html)\b/gi,
    (term) => term.toUpperCase(),
  );
}

function display(value: unknown, key: string): string {
  if (value == null || value === "") return "Clear";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (key === "locationCode" && typeof value === "number")
    return (
      LOCATION_OPTIONS.find((o) => o.code === value)?.label ?? String(value)
    );
  if (key === "languageCode" && typeof value === "string")
    return SERP_LANGUAGE_OPTIONS.find((o) => o.code === value)?.label ?? value;
  if (key === "devices" && value === "both") return "Desktop and mobile";
  if (
    typeof value === "string" &&
    ["devices", "scheduleInterval", "role"].includes(key)
  )
    return labelFor(value);
  if (typeof value === "number" && key.endsWith("Usd")) return "$" + value;
  if (typeof value === "number" && key.endsWith("Credits"))
    return value.toLocaleString("en-US") + " credits";
  if (typeof value === "number" || typeof value === "string")
    return String(value);
  throw new Error("Invalid field value");
}

// A single review vocabulary for every tool. Preserve list boundaries,
// group nested records, and use the field a patch addresses as its label.
function fields(value: unknown, path = "", key = ""): Field[] {
  if (Array.isArray(value)) {
    if (!value.length) return [{ label: path, values: ["None"] }];
    if (value.every((v) => v === null || typeof v !== "object"))
      return [{ label: path, values: value.map((v) => display(v, key)) }];
    return value.flatMap((item, i) =>
      fields(
        item,
        key === "updates" ? "" : path + (value.length > 1 ? " " + (i + 1) : ""),
      ),
    );
  }
  if (value && typeof value === "object") {
    if (key === "scheduleTime") {
      const { weekday, hour, minute, timeZone } =
        scheduleTimeSchema.parse(value);
      const time = [hour, minute]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
      const day =
        weekday === undefined
          ? ""
          : [
              "Sunday",
              "Monday",
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
              "Saturday",
            ][weekday];
      return [
        {
          label: path,
          values: [[day, time, timeZone ?? "UTC"].filter(Boolean).join(" ")],
        },
      ];
    }
    if (
      "section" in value &&
      typeof value.section === "string" &&
      "content" in value
    )
      return fields(value.content, labelFor(value.section));
    return Object.entries(value).flatMap(([childKey, child]) => {
      const label = [path, labelFor(childKey)].filter(Boolean).join(" · ");
      return fields(child, label, childKey);
    });
  }
  return [{ label: path, values: [display(value, key)] }];
}

async function reviewAiSchedule(
  projectId: string,
  values: Record<string, unknown>,
) {
  const config = await requireConfiguration(projectId);
  const { tracker } = config;
  const { prompts, engines } = aiScope(config);
  const cost = await estimateCost({ projectId }, config);
  const hosted = await isHostedServerAuthMode();
  const { baselineCostUsd } = cost;
  const title = tracker.enabled
    ? "Update AI visibility schedule"
    : "Enable AI visibility tracking";
  delete values.enabled;
  values.scheduleInterval ??= tracker.scheduleInterval;
  if (baselineCostUsd !== null)
    values.firstCheckNow = hosted
      ? display(cost.runNowCostCredits, "costCredits")
      : display(baselineCostUsd, "costUsd");
  values.perScheduledCheck = hosted
    ? display(cost.costCredits, "costCredits")
    : display(cost.costUsd, "costUsd");
  values.answersPerCheck = cost.observations;
  values.locationCode = tracker.locationCode;
  values.languageCode = tracker.languageCode;
  values.engines = engines.map((engine) => AI_ENGINE_LABELS[engine]);
  values.prompts = prompts.map((prompt) => prompt.text);
  const note =
    baselineCostUsd !== null
      ? "Approval starts a paid baseline check now. Each scheduled check is billed separately. Costs are estimates."
      : "Each scheduled check is billed separately. Costs are estimates.";
  return { title, note, reviewed: { config, baselineCostUsd } };
}

// Freeze defaults in the approved payload as well as the human-readable card.
export async function prepareProposal(
  project: Pick<
    EnsuredProject,
    "id" | "name" | "domain" | "locationCode" | "languageCode"
  >,
  action: PendingAction,
) {
  const { name } = action;
  const trackerInput =
    name === createRankTrackerTool.name
      ? resolveRankTrackerInput(
          z
            .object(createRankTrackerTool.config.inputSchema)
            .parse({ domain: project.domain ?? undefined, ...action.input }),
          project,
        )
      : null;
  const input = trackerInput ?? action.input;
  const { projectId: _, ...values }: Record<string, unknown> = input;
  let title = action.title;
  let note: string | undefined;
  const reviewed: ReviewedState = {};
  if (
    typeof values.trackerId === "string" &&
    name.includes("rank") &&
    !name.includes("local")
  ) {
    const tracker = await getValidatedConfig(values.trackerId, project.id);
    values.tracker = [
      tracker.domain,
      tracker.locationName ?? display(tracker.locationCode, "locationCode"),
      display(tracker.languageCode, "languageCode"),
      display(tracker.devices, "devices"),
    ]
      .filter(Boolean)
      .join(" · ");
    delete values.trackerId;
    if (Array.isArray(values.keywordIds)) {
      const ids = new Set(values.keywordIds);
      const keywords = await RankTrackingRepository.getKeywordsForConfig(
        tracker.id,
      );
      const selected = keywords.filter((kw) => ids.has(kw.id));
      if (selected.length !== ids.size) throw new AppError("NOT_FOUND");
      values.keywords = selected.map((kw) => kw.keyword);
      delete values.keywordIds;
    }
  }
  if (name === "save_report")
    note = "This saves a report in the project. It won’t create a public link.";
  if (typeof values.reportId === "string") {
    const report = await ReportService.getReport(project.id, values.reportId);
    values.report = report.title;
    delete values.reportId;
    if (name === "set_report_sharing") {
      title = values.public ? "Publish report" : "Revoke public link";
      note = values.public
        ? "Anyone with the link can read the latest version."
        : "The existing link will stop working.";
      delete values.public;
    }
    if (name === "delete_report")
      note = "This permanently removes the report and its links.";
    if (name === "save_report") {
      title = "Replace report";
      reviewed.reportPublic = !!report.shareToken;
      note = reviewed.reportPublic
        ? "The public link will show the replacement. This can’t be undone."
        : "This replaces the workspace copy and can’t be undone.";
    }
  }
  if (
    name === "add_rank_tracking_keywords" &&
    values.maxEstimatedScheduledCheckCredits
  )
    note = "Scheduled checks will include these keywords.";
  if (
    values.enabled !== false &&
    values.scheduleInterval &&
    values.scheduleInterval !== "manual"
  )
    note = "Scheduled checks use credits each time they run.";
  if (trackerInput) {
    const {
      domain,
      locationCode,
      languageCode,
      locationName,
      scheduleInterval,
    } = trackerInput;
    const existing =
      await RankTrackingRepository.getConfigByProjectDomainMarket(
        project.id,
        domain,
        locationCode,
        languageCode,
        locationName ?? null,
      );
    const scheduled = isScheduledRankTrackingInterval(scheduleInterval);
    if (scheduled) note = "Scheduled checks use credits once you add keywords.";
    reviewed.archivedTracker = null;
    if (existing && !existing.isActive) {
      title = "Reactivate rank tracker";
      const keywords = await RankTrackingRepository.getKeywordsForConfig(
        existing.id,
      );
      reviewed.archivedTracker = {
        id: existing.id,
        keywordIds: keywords.map((kw) => kw.id),
      };
      const retained = keywords.map((kw) => kw.keyword);
      values.retainedKeywords = retained;
      if (retained.length && scheduled) {
        const estimate = estimateScheduledRankCheckCredits(
          quoteRankCheck(
            await getSerpPricing(locationCode),
            retained,
            trackerInput,
          ),
          scheduleInterval,
        );
        note = `Paid checks will resume at an estimated ${display(estimate.costCredits, "costCredits")} per check, or ${display(estimate.monthlyCostCredits, "monthlyCostCredits")} per month.`;
      }
    }
  }
  if (name === "set_ai_visibility_schedule" && values.enabled) {
    const schedule = await reviewAiSchedule(project.id, values);
    reviewed.aiSchedule = schedule.reviewed;
    title = schedule.title;
    note = schedule.note;
  }
  if (name === "generate_ai_visibility_prompts")
    note =
      "This uses one paid model call to suggest prompts. It won’t save them or start tracking.";
  if (name === "research_ai_visibility_prompts")
    note =
      "New research uses credits for a prompt search and a relevance check. Cached results are free.";
  if (name === "save_ai_visibility_tracker")
    note = "New trackers start weekly paid checks.";
  if (
    name === "save_project_website_setup" ||
    name === "complete_ai_research_setup"
  )
    note =
      "Setting up a new AI tracker starts weekly paid checks for up to three topics.";
  return {
    action: { name, title, input },
    preview: {
      title,
      project: project.name,
      fields: fields(values),
      ...(note ? { note } : {}),
    },
    reviewed,
  };
}
