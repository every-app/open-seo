import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon } from "@phosphor-icons/react";
import { sortBy } from "remeda";
import { Btn } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import {
  bingErrorMessage,
  bingSitesOptions,
} from "@/client/features/bing/bingQueries";

/**
 * The verified sites the member's key can read. The one whose host matches
 * the project's domain comes first and is preselected.
 */
export function BingSitePicker({
  projectId,
  saving,
  onSave,
  onCancel,
}: {
  projectId: string;
  saving: boolean;
  onSave: (siteUrl: string) => void;
  onCancel?: () => void;
}) {
  const sitesQuery = useQuery(bingSitesOptions(projectId));
  const [choice, setChoice] = useState<string | null>(null);

  if (sitesQuery.isPending) {
    return (
      <div
        role="status"
        aria-label="Loading Bing sites"
        className="o-ws-gcard-wait"
      >
        <span className="o-ghost" style={{ width: 160 }} />
        <span className="o-ghost" style={{ width: "100%", height: 28 }} />
      </div>
    );
  }
  if (sitesQuery.isError) {
    return (
      <QueryError
        cause={sitesQuery.error}
        fallback={bingErrorMessage(
          sitesQuery.error,
          "Couldn't load your Bing sites.",
        )}
        onRetry={() => void sitesQuery.refetch()}
        isRetrying={sitesQuery.isFetching}
      />
    );
  }
  if (sitesQuery.data.keyInvalid) {
    return (
      <QueryError fallback="Bing no longer accepts your saved API key. Replace it above to list your sites." />
    );
  }

  const sites = sortBy(sitesQuery.data.sites, [
    (site) => site.matchesProjectDomain,
    "desc",
  ]);
  if (sites.length === 0) {
    return (
      <p className="o-ws-gcard-desc">
        Your Bing Webmaster account has no verified sites yet. Add and verify
        this site in Bing Webmaster Tools (importing it from Google Search
        Console is the quickest way), then come back.
      </p>
    );
  }

  const selected =
    choice ??
    sites.find((site) => site.isSelected)?.siteUrl ??
    sites.find((site) => site.matchesProjectDomain)?.siteUrl ??
    null;

  return (
    <fieldset disabled={saving} className="o-ws-gcard-picker">
      <p className="font-medium" id="bing-site-picker-label">
        Choose the Bing site
      </p>
      <div
        className="o-radio-list"
        role="radiogroup"
        aria-labelledby="bing-site-picker-label"
      >
        {sites.map((site) => (
          <button
            key={site.siteUrl}
            type="button"
            role="radio"
            className="o-radio"
            aria-checked={site.siteUrl === selected}
            onClick={() => setChoice(site.siteUrl)}
          >
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="break-all">{site.siteUrl}</span>
              {site.matchesProjectDomain ? (
                <span className="o-ws-tag o-ws-tag-accent">
                  Matches this project
                </span>
              ) : null}
              {site.isSelected ? (
                <span className="o-ws-tag">Connected</span>
              ) : null}
            </span>
            <CheckIcon aria-hidden />
          </button>
        ))}
      </div>
      <div className="o-ws-gcard-actions">
        {onCancel ? (
          <Btn variant="quiet" size="sm" onClick={onCancel}>
            Cancel
          </Btn>
        ) : null}
        <Btn
          variant="primary"
          size="sm"
          disabled={!selected}
          pending={saving}
          onClick={() => selected && onSave(selected)}
        >
          Connect site
        </Btn>
      </div>
    </fieldset>
  );
}
