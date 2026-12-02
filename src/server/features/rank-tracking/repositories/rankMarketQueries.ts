import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { InferInsertModel } from "drizzle-orm";
import { db } from "@/db";
import { rankCheckRuns, rankTrackingConfigs } from "@/db/schema";

export async function getConfigByProjectDomainMarket(
  projectId: string,
  domain: string,
  locationCode: number,
  languageCode: string,
  locationName: string | null,
) {
  const rows = await db
    .select()
    .from(rankTrackingConfigs)
    .where(
      and(
        eq(rankTrackingConfigs.projectId, projectId),
        eq(rankTrackingConfigs.domain, domain),
        eq(rankTrackingConfigs.locationCode, locationCode),
        eq(rankTrackingConfigs.languageCode, languageCode),
        // National (NULL) and per-city configs are distinct rows — mirrors
        // the partial unique indexes, so a national config and any number of
        // city configs can coexist for the same domain.
        locationName === null
          ? isNull(rankTrackingConfigs.locationName)
          : eq(rankTrackingConfigs.locationName, locationName),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function updateConfig(
  configId: string,
  projectId: string,
  data: Partial<InferInsertModel<typeof rankTrackingConfigs>>,
) {
  const changedMarket = or(
    ...(
      ["domain", "locationCode", "locationName", "languageCode"] as const
    ).flatMap((key) =>
      data[key] === undefined
        ? []
        : [sql`${rankTrackingConfigs[key]} is distinct from ${data[key]}`],
    ),
  );
  const version = rankTrackingConfigs.marketVersion;
  await db
    .update(rankTrackingConfigs)
    .set({
      ...data,
      ...(changedMarket && {
        marketVersion: sql`case when ${changedMarket} then ${version} + 1 else ${version} end`,
      }),
    })
    .where(
      and(
        eq(rankTrackingConfigs.id, configId),
        eq(rankTrackingConfigs.projectId, projectId),
      ),
    );
}

/** Earlier markets remain stored and addressable by run ID. */
export function inCurrentRankMarket() {
  return sql`exists (
    select 1 from rank_tracking_configs as current_tracker
    where current_tracker.id = rank_check_runs.config_id
      and (
        (rank_check_runs.domain is null and current_tracker.market_version = rank_check_runs.market_version)
        or (
          current_tracker.domain = rank_check_runs.domain
          and current_tracker.location_code = rank_check_runs.location_code
          and current_tracker.location_name is not distinct from rank_check_runs.location_name
          and current_tracker.language_code = rank_check_runs.language_code
        )
      )
  )`;
}

export function rankRunIsActive() {
  return inArray(rankCheckRuns.status, ["pending", "running"]);
}

/** Status also includes the run that holds the tracker's active slot. */
export function rankRunIsVisible() {
  return or(rankRunIsActive(), inCurrentRankMarket());
}
