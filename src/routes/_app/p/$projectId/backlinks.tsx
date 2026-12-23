import {
  BacklinksSettings,
  preferredProvider,
} from "@/client/features/backlinks/BacklinksSettings";
import { getMozEnabled } from "@/serverFunctions/mozBacklinks";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BacklinksPage } from "@/client/features/backlinks/BacklinksPage";
import { MozBacklinksPage } from "@/client/features/backlinks/moz/MozBacklinksPage";
import { DEFAULT_BACKLINKS_PAGE_SIZE } from "@/types/schemas/backlinks";
import { backlinksPageSearchSchema } from "@/types/schemas/mozBacklinks";
import { defaultScopeForInput } from "@/shared/researchScope";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/backlinks")({
  loader: () => getMozEnabled(),
  head: () => pageHead("Backlinks"),
  validateSearch: backlinksPageSearchSchema,
  component: BacklinksRoute,
});

function BacklinksRoute() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  const {
    target = "",
    scope: rawScope,
    tab = "backlinks",
    page = 1,
    size = DEFAULT_BACKLINKS_PAGE_SIZE,
    sort,
    order,
    view,
    includeSpam,
    provider: requested,
    status,
  } = Route.useSearch();
  const scope = rawScope ?? defaultScopeForInput(target);

  const mozEnabled = Route.useLoaderData();
  const folder = scope === "subfolder";
  const provider =
    folder || !mozEnabled
      ? "dataforseo"
      : (requested ?? preferredProvider(projectId) ?? "moz");
  const settings = mozEnabled ? (
    <BacklinksSettings
      projectId={projectId}
      value={provider}
      folder={folder}
      navigate={navigate}
    />
  ) : null;
  if (provider === "moz") {
    return (
      <MozBacklinksPage
        projectId={projectId}
        navigate={navigate}
        settings={settings}
        searchState={{
          target,
          scope,
          tab: scope === "exact_url" && tab === "pages" ? "backlinks" : tab,
          sort,
          status,
          includeSpam,
          view,
        }}
      />
    );
  }

  return (
    <BacklinksPage
      projectId={projectId}
      navigate={navigate}
      settings={settings}
      searchState={{
        target,
        scope,
        // Referring domains can't be filtered to a subfolder.
        tab: scope === "subfolder" && tab === "domains" ? "backlinks" : tab,
        page,
        pageSize: size,
        sort,
        order,
        view,
        includeSpam,
      }}
    />
  );
}
