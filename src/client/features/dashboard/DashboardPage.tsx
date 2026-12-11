import { useRef } from "react";
import { cn } from "cn";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { WarningIcon, LinkIcon, GearSixIcon } from "@phosphor-icons/react";
import type { z } from "zod";
import { AuditStatus } from "@/shared/audit-status";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  PageFrame,
  PageHead,
  SectionMessage,
  useLozenge,
} from "@/client/components/optic";
import type { dashboardSiteTabSchema } from "@/types/schemas/dashboard";
import {
  getDashboardActivation,
  getDashboardOverview,
} from "@/serverFunctions/dashboard";
import { DashboardOnboarding } from "./DashboardOnboarding";
import { isAgentConnected } from "./dashboardSteps";
import {
  DashboardAgentCard,
  DashboardAgentPromptCard,
} from "./DashboardAgentCard";
import { WorkspaceMergeBanner } from "./WorkspaceMergeBanner";
import { SearchPanel } from "./SearchPanel";
import { AnalyticsCard } from "./AnalyticsCard";
import { RankingsPanel, rankSummariesQueryOptions } from "./RankingsPanel";
import { SiteHealthPanel } from "./SiteHealthPanel";
import { DashboardLinkActivity } from "./DashboardLinkActivity";
import { DashboardKeywords } from "./DashboardKeywords";
import { DashboardBacklinks } from "./DashboardBacklinks";
import { Ghost } from "./parts";

type Tab = z.infer<typeof dashboardSiteTabSchema>;

const TABS: { value: Tab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "keywords", label: "Keywords" },
  { value: "backlinks", label: "Backlinks" },
];

/**
 * The project dashboard: what changed on the site and what to do next. Setup
 * steps lead while any remain; then one panel per source in a fixed order, so
 * connecting a source fills its panel in place.
 */
export function DashboardPage({
  projectId,
  tab = "overview",
  onTabChange,
}: {
  projectId: string;
  tab?: Tab;
  onTabChange: (tab: Tab) => void;
}) {
  const activationQuery = useQuery({
    queryKey: ["dashboardActivation", projectId],
    queryFn: () => getDashboardActivation({ data: { projectId } }),
    // Setup steps complete from research pages and agents, so recheck on
    // every return to the dashboard.
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const overviewQuery = useQuery({
    queryKey: ["dashboardOverview", projectId],
    queryFn: () => getDashboardOverview({ data: { projectId } }),
    refetchInterval: (query) =>
      query.state.data?.audit?.status === AuditStatus.Running ? 3000 : false,
  });
  const rankSummariesQuery = useQuery({
    ...rankSummariesQueryOptions(projectId),
    enabled: tab === "overview",
  });

  const activation = activationQuery.data;
  const overview = overviewQuery.data;

  if (activationQuery.isError && !activation) {
    return (
      <DashboardFrame tab={tab} onTabChange={onTabChange}>
        <section className="o-panel o-thick o-cast">
          <SectionMessage
            icon={WarningIcon}
            tone="bad"
            title="Couldn't load your dashboard"
            actions={
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                disabled={activationQuery.isFetching}
                onClick={() => void activationQuery.refetch()}
              >
                Try again
              </button>
            }
          >
            {getStandardErrorMessage(
              activationQuery.error,
              "Something went wrong.",
            )}
          </SectionMessage>
        </section>
      </DashboardFrame>
    );
  }

  // Wait for the overview too: rendering panels from `overview === undefined`
  // flashes their empty states once the real data lands. An overview error
  // falls through so the page still loads, with the error in the site health
  // panel. The tracker list decides whether Rankings takes a cell, so the
  // overview waits for it rather than reflowing when it lands.
  if (
    !activation ||
    overviewQuery.isPending ||
    (tab === "overview" && rankSummariesQuery.isPending)
  ) {
    return <DashboardSkeleton tab={tab} />;
  }

  const gscConnected = activation.gsc.connected;
  const analyticsProvider = activation.analytics.provider;
  const agentConnected = isAgentConnected(activation);
  // An agent is connected, but no one in the organization has used OpenSEO
  // from one yet.
  const agentNeverUsed =
    activation.mcp.authorizedAt !== null &&
    activation.mcp.firstToolCallAt === null;

  return (
    <DashboardFrame
      tab={tab}
      onTabChange={onTabChange}
      actions={
        <Link
          to="/p/$projectId/settings"
          params={{ projectId }}
          className="o-btn o-btn-secondary o-sm"
        >
          <GearSixIcon aria-hidden />
          Project settings
        </Link>
      }
    >
      {/* The agent cards are separate from the checklist's agent step:
          skipping the step leaves the cards, and dismissing the cards leaves
          the step. */}
      {usesBetterAuthClient() && !activation.mcp.cardDismissed ? (
        !agentConnected ? (
          <DashboardAgentCard projectId={projectId} />
        ) : agentNeverUsed ? (
          <DashboardAgentPromptCard
            projectId={projectId}
            domain={activation.domain}
          />
        ) : null
      ) : null}

      <WorkspaceMergeBanner />

      {activationQuery.isError ? (
        <RefreshError
          message={getStandardErrorMessage(
            activationQuery.error,
            "Couldn't refresh your dashboard.",
          )}
          retrying={activationQuery.isFetching}
          onRetry={() => void activationQuery.refetch()}
        />
      ) : null}

      {tab === "overview" ? (
        <>
          <DashboardOnboarding
            key={projectId}
            projectId={projectId}
            activation={activation}
          />
          {/* One fixed order for every project, so connecting or scanning
              fills a panel in place. Only the open view mounts, so the paid
              backlink lists load only when their view opens. */}
          <div className="o-dash-grid" role="tabpanel" aria-label="Overview">
            <SearchPanel
              projectId={projectId}
              connected={gscConnected}
              siteUrl={activation.gsc.siteUrl}
            />
            {analyticsProvider || !activation.analytics.cardDismissedAt ? (
              <AnalyticsCard
                projectId={projectId}
                provider={analyticsProvider}
              />
            ) : null}
            <RankingsPanel projectId={projectId} domain={activation.domain} />
            <SiteHealthPanel
              projectId={projectId}
              domain={activation.domain}
              audit={overview?.audit ?? null}
              error={overviewQuery.isError ? overviewQuery.error : null}
              retrying={overviewQuery.isFetching}
              onRetry={() => void overviewQuery.refetch()}
            />
            {activation.domain ? (
              <DashboardLinkActivity
                projectId={projectId}
                domain={activation.domain}
              />
            ) : null}
          </div>
        </>
      ) : tab === "keywords" ? (
        <div role="tabpanel" aria-label="Keywords" className="o-dash-view">
          <DashboardKeywords
            key={`${projectId}:${activation.domain}`}
            projectId={projectId}
            connected={gscConnected}
            siteUrl={activation.gsc.siteUrl}
          />
        </div>
      ) : (
        <div role="tabpanel" aria-label="Backlinks" className="o-dash-view">
          {activation.domain ? (
            <DashboardBacklinks
              key={activation.domain}
              projectId={projectId}
              domain={activation.domain}
            />
          ) : (
            <section className="o-panel o-thick o-cast">
              <SectionMessage
                icon={LinkIcon}
                title="See who links to your website"
                actions={
                  <Link
                    to="/p/$projectId/settings"
                    params={{ projectId }}
                    className="o-btn o-btn-primary o-sm"
                  >
                    Add your website
                  </Link>
                }
              >
                Add your website to track new and lost backlinks and the sites
                sending them.
              </SectionMessage>
            </section>
          )}
        </div>
      )}
    </DashboardFrame>
  );
}

/**
 * The page is named for the view, like its sidebar row. The project and its
 * website are named once, in the sidebar's project switcher.
 */
function DashboardFrame({
  tab,
  onTabChange,
  actions,
  children,
}: {
  tab: Tab;
  onTabChange?: (tab: Tab) => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="o-area-dashboard">
      <PageFrame
        head={<PageHead title="Dashboard" actions={actions} />}
        band={<ViewTabs value={tab} onChange={onTabChange} />}
      >
        {children}
      </PageFrame>
    </div>
  );
}

/**
 * The dashboard's three views as tabs on a glass lozenge.
 */
function ViewTabs({
  value,
  onChange,
}: {
  value: Tab;
  onChange?: (tab: Tab) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const lz = useRef<HTMLSpanElement>(null);
  useLozenge(box, lz, value);
  return (
    <div
      ref={box}
      role="tablist"
      aria-label="Your website dashboard"
      className="o-seg o-dash-tabs"
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step || !onChange) return;
        event.preventDefault();
        const index = TABS.findIndex((item) => item.value === value);
        const next = TABS[(index + step + TABS.length) % TABS.length];
        onChange(next.value);
        box.current
          ?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)
          ?.focus();
      }}
    >
      <span ref={lz} className="o-lz o-thick o-cast" aria-hidden />
      {TABS.map((item) => {
        const on = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            data-value={item.value}
            data-lz-on={on ? "" : undefined}
            disabled={!onChange}
            onClick={() => onChange?.(item.value)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function RefreshError({
  message,
  retrying,
  onRetry,
}: {
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="o-error-strip o-dash-strip" role="alert">
      <WarningIcon aria-hidden />
      <span>{message} What you see may be out of date.</span>
      <button
        type="button"
        className="o-btn o-btn-secondary o-sm"
        disabled={retrying}
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}

const SKELETON_CARDS = [
  "steps",
  "connect",
  "connect",
  "stats",
  "stats",
] as const;

/** The dashboard before its data arrives; the landing redirect shows it too. */
export function DashboardSkeleton({ tab = "overview" }: { tab?: Tab }) {
  return (
    <div className="o-area-dashboard" aria-busy>
      <PageFrame
        head={<PageHead title="Dashboard" />}
        band={<ViewTabs value={tab} />}
      >
        {/* The overview's fixed order: Get started, the two connection
            cards, then Rankings and Site health. Each ghost keeps its card's
            height, so nothing jumps when the page lands. */}
        <div className="o-dash-grid" aria-hidden>
          {SKELETON_CARDS.map((card, index) => (
            <section
              key={index}
              className={cn(
                "o-panel o-thick o-cast o-dash-panel o-dash-skel",
                card === "steps" && "o-wide",
              )}
              data-card={card}
            >
              <header className="o-dash-head">
                <Ghost width={card === "steps" ? 120 : 140} />
              </header>
              <div className="o-dash-body">
                {card === "stats" ? (
                  <div className="o-dash-stats">
                    {[64, 56, 72].map((w, i) => (
                      <div key={i} className="o-stat">
                        <Ghost width={72} height={6} />
                        <Ghost
                          width={w}
                          height={14}
                          className="o-dash-ghost-v"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="o-dash-ghost-lines">
                    <Ghost width={card === "steps" ? 360 : 220} />
                    <Ghost width={card === "steps" ? 280 : 160} />
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      </PageFrame>
    </div>
  );
}
