import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";
import { globalServerFunctionMiddleware } from "@/serverFunctions/middleware";
import { reloadForNewDeploy } from "@/client/lib/reloadForNewDeploy";

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

// Every server function answer names the build that sent it. A tab opened
// before a deploy still runs the old build, and the new server's answers can
// break it: a field the deploy renamed (the old dashboard read
// `activation.ga4` after it became `activation.analytics`), or a server
// function it removed. On a different build the tab reloads instead.
const BUILD_HEADER = "x-openseo-build";

const buildHeaderMiddleware = createMiddleware().server(
  async ({ next, handlerType }) => {
    if (handlerType !== "serverFn") return next();
    try {
      const result = await next();
      result.response.headers.set(BUILD_HEADER, import.meta.env.BUILD_ID);
      return result;
    } catch (error) {
      // TanStack throws for a server function ID this build doesn't have, and
      // its request handler would turn that into a 500 without the header.
      // This has to run as request middleware: by the time startHandler
      // returns, the error is already a 500.
      if (
        error instanceof Error &&
        error.message.startsWith("Server function info not found")
      ) {
        return new Response("This page is out of date. Reload to continue.", {
          status: 409,
          headers: {
            "Content-Type": "text/plain",
            [BUILD_HEADER]: import.meta.env.BUILD_ID,
          },
        });
      }
      throw error;
    }
  },
);

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware, buildHeaderMiddleware],
  functionMiddleware: globalServerFunctionMiddleware,
  serverFns: {
    // Client-side only.
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      const build = response.headers.get(BUILD_HEADER);
      if (build !== null && build !== import.meta.env.BUILD_ID) {
        if (!reloadForNewDeploy()) {
          throw new Error("This page is out of date. Reload to continue.");
        }
        // Never settle, so this build's code doesn't run on the other
        // build's answer while the page reloads.
        return new Promise<never>(() => {});
      }
      return response;
    },
  },
}));
