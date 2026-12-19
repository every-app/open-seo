// SEO Wrapped values the server and the slides share.

export enum WrappedPeriodMode {
  // From the day the project was created in OpenSEO.
  SinceInstall = "since_install",
  // Created too recently to compare: the deck covers the Search Console
  // history from before the project, and leaves out work done in OpenSEO.
  New = "new",
  // Older than two windows of Search Console history: the latest window.
  Recent = "recent",
}

export enum WrappedWin {
  Clicks = "clicks",
  Impressions = "impressions",
  Top10 = "top10",
  Climbers = "climbers",
}
