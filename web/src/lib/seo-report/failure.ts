import { countryLabel } from "@/lib/free-tools/countries";

// Why a request ended without a report. The "couldn't write it" email says
// our sentence for the reason, never the model's own words: the model reads
// pages anyone could have written, and the email goes to an address the
// sender chose.

export enum ReportFailure {
  /** The site says the company has closed. */
  Closed = "closed",
  /** The site has moved to another address. */
  Moved = "moved",
  OutsideMarket = "outside_market",
  /** Older US-only runs may still have an email waiting. */
  NotUnitedStates = "not_united_states",
  /** It waited in line longer than a request may. */
  Busy = "busy",
  /** Anything else: the model's provider, a limit, a hand-in that doesn't fit. */
  Failed = "failed",
}

/** The reasons the model may give for stopping. A stop with any other reason is a failed report. */
export const STOP_REASONS = [
  ReportFailure.Closed,
  ReportFailure.Moved,
  ReportFailure.OutsideMarket,
  ReportFailure.Failed,
] as const;

export function failureSentence(
  failure: ReportFailure,
  locationCode: number,
): string {
  switch (failure) {
    case ReportFailure.Closed:
      return "The site says the company has closed.";
    case ReportFailure.Moved:
      return "The site has moved to another address. You can ask for a report on the new one.";
    case ReportFailure.NotUnitedStates:
    case ReportFailure.OutsideMarket:
      return `This site doesn't appear to serve the selected market (${countryLabel(locationCode)}). If you chose the wrong country, you can try again tomorrow.`;
    case ReportFailure.Busy:
      return "We had more requests than we could write. You can ask again.";
    case ReportFailure.Failed:
      return "Something went wrong while it was being written. You can ask again.";
  }
}
