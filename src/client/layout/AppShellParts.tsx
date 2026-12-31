import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  WarningIcon,
  ArrowSquareOutIcon,
  InfoIcon,
} from "@phosphor-icons/react";
import { AppBanner } from "@/client/layout/AppBanner";
import { dataforseoHelpLinkOptions } from "@/client/navigation/items";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import { Btn, btnClass, GlassDialog } from "@/client/components/optic";

function SeoApiStatusBanners({
  shouldShowSeoApiWarning,
  seoApiKeyStatusError,
}: {
  shouldShowSeoApiWarning: boolean;
  seoApiKeyStatusError: boolean;
}) {
  const icon = <WarningIcon className="size-4 shrink-0" />;
  const helpLink = (
    <Link {...dataforseoHelpLinkOptions} className="o-ws-link">
      help page
    </Link>
  );
  return (
    <>
      {shouldShowSeoApiWarning ? (
        <AppBanner variant="warning" icon={icon}>
          {isEveryAppClientAuthMode() ? (
            <>
              DataForSEO isn&apos;t set up on your Every App gateway yet. An
              owner or admin sets it with{" "}
              <code>pnpm everyapp secret set DATAFORSEO_API_KEY</code>, or{" "}
              <code>TREG_API_TOKEN</code> to use treg instead. Steps on the{" "}
              {helpLink}.
            </>
          ) : (
            <>
              Setup needed: add your DataForSEO API key to use OpenSEO features.
              See the quick steps on the {helpLink}.
            </>
          )}
        </AppBanner>
      ) : null}

      {seoApiKeyStatusError ? (
        <AppBanner variant="info" icon={icon}>
          We could not verify your DataForSEO setup. If features are not
          working, check the setup steps on the {helpLink}.
        </AppBanner>
      ) : null}
    </>
  );
}

function ProviderOutageBanner() {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <AppBanner
      variant="warning"
      icon={<WarningIcon className="size-4 shrink-0" />}
    >
      A provider outage may delay or disrupt keyword research, domain lookups,
      rank tracking, local SEO and AI visibility checks.{" "}
      <button
        type="button"
        className="o-ws-link"
        onClick={() => setDismissed(true)}
      >
        Dismiss
      </button>
    </AppBanner>
  );
}

const DOCKER_MOVE_URL =
  "https://github.com/every-app/open-seo/blob/main/docs/SELF_HOSTING_DOCKER.md#move-from-the-old-docker-image";
const DOCKER_MOVE_DISMISSED_KEY = "openseo:docker-move-dismissed";

// The old single-container Docker image builds the app at startup with this
// flag set (deploy/docker/Dockerfile), so only its users see the notice.
function LegacyDockerBanner() {
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(DOCKER_MOVE_DISMISSED_KEY) === "1",
  );
  if (import.meta.env.VITE_OPENSEO_LEGACY_DOCKER !== "true" || dismissed) {
    return null;
  }
  return (
    <AppBanner variant="info" icon={<InfoIcon className="size-4 shrink-0" />}>
      A new OpenSEO Docker setup starts in seconds and supports accounts. This
      image keeps getting updates, and moving keeps your data.{" "}
      <a
        href={DOCKER_MOVE_URL}
        target="_blank"
        rel="noreferrer"
        className="o-ws-link"
      >
        How to move
      </a>{" "}
      ·{" "}
      <button
        type="button"
        className="o-ws-link"
        onClick={() => {
          localStorage.setItem(DOCKER_MOVE_DISMISSED_KEY, "1");
          setDismissed(true);
        }}
      >
        Dismiss
      </button>
    </AppBanner>
  );
}

function MissingSeoSetupModal({ onClose }: { onClose: () => void }) {
  const everyApp = isEveryAppClientAuthMode();
  return (
    <GlassDialog
      closeButton
      className="[--o-dialog-title-h:32px]"
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-warning/20 text-warning">
            <WarningIcon className="size-4" aria-hidden />
          </span>
          {everyApp ? "DataForSEO isn't set up yet" : "One quick setup step"}
        </span>
      }
      description={
        everyApp ? (
          <>
            An owner or admin sets it on your Every App gateway with{" "}
            <code>pnpm everyapp secret set DATAFORSEO_API_KEY</code>, or{" "}
            <code>TREG_API_TOKEN</code> to use treg instead.
          </>
        ) : (
          "Add your DataForSEO API key to start using OpenSEO."
        )
      }
      actions={
        <>
          <Btn variant="quiet" onClick={onClose}>
            Dismiss
          </Btn>
          <Link
            {...dataforseoHelpLinkOptions}
            onClick={onClose}
            className={btnClass("primary")}
          >
            Open setup guide
            <ArrowSquareOutIcon aria-hidden />
          </Link>
        </>
      }
    />
  );
}

export {
  LegacyDockerBanner,
  MissingSeoSetupModal,
  ProviderOutageBanner,
  SeoApiStatusBanners,
};
