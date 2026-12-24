import { createRoot } from "react-dom/client";
import { IconContext } from "@phosphor-icons/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { Button } from "@/client/components/ui/button";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Skeleton } from "@/client/components/ui/skeleton";
import { safeHttpUrl } from "@/shared/safe-url";
import { EMBED_PAGE_ELEMENT_ID, embedPageSchema } from "@/shared/embeds";
import {
  WidgetTool,
  mcpMetaOutputSchema,
  searchConsoleSchema,
  serpSchema,
} from "@/shared/mcp-contracts";
import type { WidgetHost } from "./host";
import { useMcpHost } from "./useMcpHost";
import { EmbedDashboard } from "../features/embeds/EmbedDashboard";
import { TooltipProvider } from "@/client/components/ui/tooltip";
import { SearchConsoleWidget } from "./SearchConsoleWidget";
import { SerpWidget } from "./SerpWidget";
// oxlint-disable-next-line import/no-unassigned-import -- Vite emits the widget's app stylesheet.
import "@/client/styles/app.css";
// oxlint-disable-next-line import/no-unassigned-import -- Widget document overrides follow the app stylesheet.
import "./widgets.css";

/** An MCP widget, drawn from the conversation’s latest tool result. */
function WidgetBody({ host }: { host: WidgetHost }) {
  const snapshot = host.snapshot;
  const tool = snapshot?.context.tool;
  const search =
    tool === WidgetTool.SearchConsole
      ? searchConsoleSchema.safeParse(snapshot?.data)
      : null;
  const serp =
    tool === WidgetTool.Serp ? serpSchema.safeParse(snapshot?.data) : null;
  return (
    <>
      {host.error && (
        <Alert variant="destructive">
          <AlertDescription className="whitespace-pre-wrap text-foreground">
            {host.error}
          </AlertDescription>
        </Alert>
      )}
      {!snapshot && !host.error ? (
        <div role="status" aria-busy="true" className="space-y-3">
          <span className="text-sm text-muted-foreground">
            Loading OpenSEO results…
          </span>
          <Skeleton className="h-10" />
          <Skeleton className="h-24" />
        </div>
      ) : search?.success ? (
        <SearchConsoleWidget host={host} data={search.data} />
      ) : serp?.success ? (
        <SerpWidget host={host} data={serp.data} />
      ) : snapshot ? (
        <p role="alert">
          {host.conversation
            ? "Could not read these results. Ask your assistant to run the OpenSEO tool again."
            : "Could not read these results. Refresh to try again."}
        </p>
      ) : null}
      {host.notice && (
        <p role="status" className="text-sm">
          {host.notice}
        </p>
      )}
    </>
  );
}

/** Inside an MCP client's conversation. */
function McpWidget() {
  const host = useMcpHost();
  const meta = mcpMetaOutputSchema.safeParse(host.snapshot?.data.meta);
  const appUrl = safeHttpUrl(meta.success ? meta.data.url : undefined);
  return (
    <main className="space-y-4 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <span className="font-medium">OpenSEO</span>
        {appUrl && (
          <Button
            variant="ghost"
            disabled={!host.isConnected || host.busy}
            onClick={() => host.open(appUrl)}
          >
            Open in OpenSEO
            <ArrowSquareOutIcon />
          </Button>
        )}
      </header>
      <WidgetBody host={host} />
    </main>
  );
}

const embed = document.getElementById(EMBED_PAGE_ELEMENT_ID)?.textContent;

if (embed) {
  const root = document.documentElement;
  root.dataset.finish = "optic";
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const applyTheme = () => {
    root.dataset.theme = media.matches ? "openseo-dark" : "openseo";
  };
  applyTheme();
  media.addEventListener("change", applyTheme);
}

const queryClient = new QueryClient({
  defaultOptions: { mutations: { retry: false } },
});
// Bold weight, as in the app. Icons without a size of their own render at
// 24px, not Phosphor's 1em.
const ICON_DEFAULTS = { size: 24, weight: "bold" } as const;

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <IconContext.Provider value={ICON_DEFAULTS}>
      {embed ? (
        <TooltipProvider>
          <EmbedDashboard page={embedPageSchema.parse(JSON.parse(embed))} />
        </TooltipProvider>
      ) : (
        <McpWidget />
      )}
    </IconContext.Provider>
  </QueryClientProvider>,
);
