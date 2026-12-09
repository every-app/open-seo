import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon } from "@phosphor-icons/react";
import { groupBy, sortBy } from "remeda";
import { Btn } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import {
  umamiErrorMessage,
  umamiWebsitesOptions,
} from "@/client/features/umami/umamiQueries";

const PERSONAL = "Personal";

/**
 * The websites the saved credentials can read, grouped by owner: the user's
 * own ("Personal") and each team's. The one whose domain matches the
 * project's is preselected and its group comes first.
 */
export function UmamiWebsitePicker({
  projectId,
  saving,
  onSave,
  onCancel,
}: {
  projectId: string;
  saving: boolean;
  onSave: (websiteId: string) => void;
  onCancel?: () => void;
}) {
  const websitesQuery = useQuery(umamiWebsitesOptions(projectId));
  const [choice, setChoice] = useState<string | null>(null);

  if (websitesQuery.isPending) {
    return (
      <div
        role="status"
        aria-label="Loading Umami websites"
        className="o-ws-gcard-wait"
      >
        <span className="o-ghost" style={{ width: 160 }} />
        <span className="o-ghost" style={{ width: "100%", height: 28 }} />
      </div>
    );
  }
  if (websitesQuery.isError) {
    return (
      <QueryError
        cause={websitesQuery.error}
        fallback={umamiErrorMessage(
          websitesQuery.error,
          "Couldn't load your Umami websites.",
        )}
        onRetry={() => void websitesQuery.refetch()}
        isRetrying={websitesQuery.isFetching}
      />
    );
  }
  if (websitesQuery.data.credentialsInvalid) {
    return (
      <QueryError fallback="Umami no longer accepts the saved credentials. Save them again to list your websites." />
    );
  }

  const websites = websitesQuery.data.websites;
  if (websites.length === 0) {
    return (
      <p className="o-ws-gcard-desc">
        These credentials can&rsquo;t read any website yet. Add this site in
        Umami, or share it with this user or one of their teams, then come back.
      </p>
    );
  }

  const groups = sortBy(
    Object.entries(
      groupBy(websites, (website) => website.teamName ?? PERSONAL),
    ),
    [
      ([, members]) => members.some((website) => website.matchesProjectDomain),
      "desc",
    ],
    [([owner]) => owner === PERSONAL, "desc"],
    ([owner]) => owner,
  );
  const selected =
    choice ??
    websites.find((website) => website.isSelected)?.id ??
    websites.find((website) => website.matchesProjectDomain)?.id ??
    null;

  return (
    <fieldset disabled={saving} className="o-ws-gcard-picker">
      <p className="font-medium" id="umami-website-picker-label">
        Choose the Umami website
      </p>
      <div
        className="o-radio-list"
        role="radiogroup"
        aria-labelledby="umami-website-picker-label"
      >
        {groups.map(([owner, members]) => (
          <Fragment key={owner}>
            <p className="fk-group-label">{owner}</p>
            {sortBy(members, [
              (website) => website.matchesProjectDomain,
              "desc",
            ]).map((website) => (
              <button
                key={website.id}
                type="button"
                role="radio"
                className="o-radio"
                aria-checked={website.id === selected}
                onClick={() => setChoice(website.id)}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="break-all">
                    {website.name || website.domain || website.id}
                    {website.domain && website.name ? (
                      <span className="text-(--o-ink-2)">
                        {" "}
                        · {website.domain}
                      </span>
                    ) : null}
                  </span>
                  {website.matchesProjectDomain ? (
                    <span className="o-ws-tag o-ws-tag-accent">
                      Matches this project
                    </span>
                  ) : null}
                  {website.isSelected ? (
                    <span className="o-ws-tag">Connected</span>
                  ) : null}
                </span>
                <CheckIcon aria-hidden />
              </button>
            ))}
          </Fragment>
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
          Use this website
        </Btn>
      </div>
    </fieldset>
  );
}
