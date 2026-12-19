/// <reference types="vite/client" />
import {
  ClientOnly,
  HeadContent,
  Link,
  Outlet,
  Scripts,
  ScriptOnce,
  createRootRoute,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { QueryClientProvider } from "@tanstack/react-query";
import { IconContext } from "@phosphor-icons/react";
import * as React from "react";
import { DefaultCatchBoundary } from "@/client/components/DefaultCatchBoundary";
import { captureGoogleLinkError } from "@/client/features/integrations/googleLinkError";
import { ExportToSheetsModal } from "@/client/components/table/ExportToSheetsModal";
import { themePreferenceInitScript } from "@/client/lib/theme";
import { runtimeAuthModeScript } from "@/lib/auth-mode";
import { btnClass } from "@/client/components/optic";
import { AuthPageCard, AuthPageShell } from "@/client/features/auth/AuthPage";
import { cn } from "cn";
import { PrivacyBootstrap } from "@/client/components/PrivacyChoices";
import { TooltipProvider } from "@/client/components/ui/tooltip";
import appCss from "@/client/styles/app.css?url";
import { Toaster } from "sonner";
import { queryClient } from "@/client/tanstack-db";

// Capture Google link error params before the router starts — a route loader
// redirect would otherwise replace the URL and lose them. See googleLinkError.ts.
captureGoogleLinkError();

// Zod speeds up object parsing with `new Function`, after probing once whether
// the page allows it. A Content-Security-Policy without 'unsafe-eval' refuses
// the probe and reports it on every page load, so the browser is told not to
// try. Zod reads this global when it loads, which is before any app module
// could call `z.config`.
//
// The three inline scripts below go through ScriptOnce, which gives each the
// response's Content-Security-Policy nonce (router.tsx).
const zodJitlessScript = "globalThis.__zod_globalConfig={jitless:true}";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        title: "OpenSEO",
      },
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      // Disable browser auto-translate (Google Translate) app-wide. It rewrites
      // text nodes into <font> wrappers, which React then can't remove/insert,
      // crashing render with NotFoundError ("removeChild"/"insertBefore"). The
      // product UI is data-dense (keywords, domains, metrics) and not meaningful
      // to machine-translate; the marketing site is a separate app and unaffected.
      {
        name: "google",
        content: "notranslate",
      },
      {
        name: "apple-mobile-web-app-capable",
        content: "yes",
      },
      {
        name: "apple-mobile-web-app-status-bar-style",
        content: "black-translucent",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // The app's font. The page body renders on the client, so without this
      // the browser only asks for the font once text is on screen, paints the
      // fallback first and then rewraps every line when it swaps (a layout
      // shift on each first visit). Latin only; latin-ext stays on demand.
      {
        rel: "preload",
        as: "font",
        type: "font/woff2",
        href: "/fonts/instrument-sans-latin.woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "apple-touch-icon",
        sizes: "180x180",
        href: "/apple-touch-icon.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "32x32",
        href: "/favicon-32x32.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "16x16",
        href: "/favicon-16x16.png",
      },
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
    scripts: [],
  }),
  component: AppLayout,
  errorComponent: DefaultCatchBoundary,
  notFoundComponent: RootNotFound,
  shellComponent: RootDocument,
});

// An address no route matches (even one under /p/…) renders here, outside the
// app shell, so it gets the frame of the other pages outside the app.
// NotFound is for something missing inside a page that has the shell.
function RootNotFound() {
  return (
    <AuthPageShell>
      <AuthPageCard
        title="404"
        helperText="The page you are looking for does not exist."
      >
        <Link to="/" className={cn(btnClass("secondary", "lg"), "w-full")}>
          Home
        </Link>
      </AuthPageCard>
    </AuthPageShell>
  );
}

// Bold weight everywhere. Icons without a size of their own render at 24px,
// not Phosphor's 1em.
const ICON_DEFAULTS = { size: 24, weight: "bold" } as const;

function AppLayout() {
  return <Outlet />;
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const showDevtools =
    import.meta.env.DEV && import.meta.env.VITE_SHOW_DEVTOOLS !== "false";

  return (
    <html suppressHydrationWarning translate="no">
      <head>
        <ScriptOnce>{themePreferenceInitScript}</ScriptOnce>
        <ScriptOnce>{runtimeAuthModeScript()}</ScriptOnce>
        <ScriptOnce>{zodJitlessScript}</ScriptOnce>
        <HeadContent />
      </head>
      <body>
        <ClientOnly>
          <QueryClientProvider client={queryClient}>
            <IconContext.Provider value={ICON_DEFAULTS}>
              <TooltipProvider>
                <PrivacyBootstrap />
                {children}
                <ExportToSheetsModal />
                <Toaster
                  position="bottom-right"
                  mobileOffset={{ bottom: 100 }}
                />
                {showDevtools ? (
                  <TanStackDevtools
                    config={{ position: "bottom-right" }}
                    eventBusConfig={{ connectToServerBus: true }}
                    plugins={[
                      {
                        name: "TanStack Router",
                        render: <TanStackRouterDevtoolsPanel />,
                        defaultOpen: true,
                      },
                    ]}
                  />
                ) : null}
              </TooltipProvider>
            </IconContext.Provider>
          </QueryClientProvider>
        </ClientOnly>
        <Scripts />
      </body>
    </html>
  );
}
