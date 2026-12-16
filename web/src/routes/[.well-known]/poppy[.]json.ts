import { createFileRoute } from "@tanstack/react-router";
import {
  buildPoppyDocument,
  handlePoppyDiscoveryRequest,
  POPPY_WELL_KNOWN_PATH,
} from "../../../../src/shared/poppy";

const MARKETING_DOMAIN = "openseo.so";
const MARKETING_ORIGIN = `https://${MARKETING_DOMAIN}`;
const POPPY_DOCUMENT = buildPoppyDocument({
  domain: MARKETING_DOMAIN,
  logoUri: `${MARKETING_ORIGIN}/android-chrome-512x512.png`,
  mcpUrl: "https://app.openseo.so/mcp",
});

function handleRequest(request: Request) {
  if (new URL(request.url).hostname.toLowerCase() === "www.openseo.so") {
    return Response.redirect(
      `${MARKETING_ORIGIN}${POPPY_WELL_KNOWN_PATH}`,
      308,
    );
  }
  return handlePoppyDiscoveryRequest(request, POPPY_DOCUMENT);
}

export const Route = createFileRoute("/.well-known/poppy.json")({
  server: {
    handlers: {
      GET: ({ request }) => handleRequest(request),
      HEAD: ({ request }) => handleRequest(request),
      OPTIONS: ({ request }) => handleRequest(request),
    },
  },
});
