import {
  keepPreviousData,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { expect, it } from "vitest";
import { refreshSavedRankTracker } from "./rankTrackerQueries";

it("clears the edited tracker's cached measurements while keeping the active run", () => {
  const client = new QueryClient();
  const rankResults = ["rankTrackingResults", "project", "tracker", "7d"];
  const history = ["rankKeywordHistory", "project", "tracker", "keyword", 30];
  const otherTracker = ["rankTrackingResults", "project", "other", "7d"];
  const status = ["rankTrackingLatestRun", "project", "tracker"];
  client.setQueryData(rankResults, { position: 4 });
  client.setQueryData(history, [{ position: 4 }]);
  client.setQueryData(otherTracker, { position: 8 });
  client.setQueryData(status, { id: "check", status: "running" });
  const observer = new QueryObserver(client, {
    queryKey: rankResults,
    queryFn: () => Promise.resolve({ position: null }),
    placeholderData: keepPreviousData,
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    refreshSavedRankTracker(client, "project", "tracker");

    expect(observer.getCurrentResult().data).toBeUndefined();
    expect(client.getQueryData(history)).toBeUndefined();
    expect(client.getQueryData(otherTracker)).toEqual({ position: 8 });
    expect(client.getQueryData(status)).toEqual({
      id: "check",
      status: "running",
    });
  } finally {
    unsubscribe();
    client.clear();
  }
});
