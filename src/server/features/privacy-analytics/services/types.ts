export type DateRange = { startDate: string; endDate: string };

export type Totals = {
  visitors: number;
  visits: number;
  pageviews: number | null;
  bounceRate: number | null;
  avgVisitDurationSeconds: number | null;
};

export type SourceRow = {
  source: string;
  visitors: number;
  visits: number;
  pageviews: number | null;
};

export type LandingPageRow = {
  page: string;
  visitors: number;
  visits: number | null;
};

export type OrganicOverview = {
  current: Totals;
  previous: Totals | null;
  searchEngines: SourceRow[];
  aiAssistants: SourceRow[];
};

export type SiteRow = { id: string; domain: string };

/** What the service needs from Umami or Plausible, already normalized. */
export type AnalyticsClient = {
  /** Throws a VALIDATION_ERROR AppError when the credentials or site are wrong. */
  verify(): Promise<void>;
  /** The readable sites, or null when this server can't list them. */
  listSites(): Promise<SiteRow[] | null>;
  getOrganicOverview(
    range: DateRange,
    previous: DateRange,
  ): Promise<OrganicOverview>;
  getOrganicLandingPages(
    range: DateRange,
    limit: number,
  ): Promise<LandingPageRow[]>;
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
