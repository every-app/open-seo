import { modulePath } from "./ast.mjs";

function isType(node) {
  return node.importKind === "type" || node.exportKind === "type";
}

// Check re-exports and literal import()s too. Ignore import type and the
// type-only members of a mixed declaration at runtime boundaries.
function restrictImports(check, includeTypes = false) {
  return {
    create(context) {
      function visit(node) {
        const source = node.source;
        const path =
          source?.type === "TemplateLiteral" && !source.expressions.length
            ? source.quasis[0].value.cooked
            : source?.value;
        if (typeof path !== "string") return;
        if (!includeTypes && isType(node)) return;
        const names = node.specifiers?.length
          ? node.specifiers
              .filter((s) => includeTypes || !isType(s))
              .map(
                (s) =>
                  s.imported?.name ??
                  (s.type === "ExportSpecifier" ? s.local.name : "*"),
              )
          : ["*"];
        if (!names.length) return;
        const message = check(modulePath(context, path), names);
        if (message) context.report({ node: source, message });
      }
      return {
        ImportDeclaration: visit,
        ExportNamedDeclaration: visit,
        ExportAllDeclaration: visit,
        ImportExpression: visit,
      };
    },
  };
}

export const databaseImports = restrictImports((module) => {
  if (
    /^@\/db\/(?:(?:d1|pg)(?:\/|$)|[^/]+\.schema$|better-auth-schema$)/.test(
      module,
    )
  )
    return "Use @/db, @/db/schema or @/db/runBatch. Importing a driver or raw schema bypasses DATABASE_PROVIDER.";
}, true);

export const clientImports = restrictImports((module) => {
  if (
    /^@\/(?:server|db|middleware)(?:\/|$)/.test(module) ||
    module === "@/lib/auth" ||
    module === "cloudflare:workers"
  )
    return "Keep server code out of the browser. Use a server function, a shared module or import type.";
});

// src/server.ts is the only way in, and it goes through handleStaffRequest,
// which checks the Cloudflare Access sign-in before anything else runs. A route
// or server function that called the staff services would skip that check.
export const staffImports = restrictImports((module) => {
  if (/^@\/server\/features\/staff(?:\/|$)/.test(module))
    return "Staff code can act on any customer's account. Add it to handleStaffRequest or the staff MCP, which check the staff sign-in.";
});

// Keep new provider sections behind the metered public client by default.
// Callers can import the helpers below, schemas, types and constants directly.
const provider = "@/server/lib/dataforseo/";
const helpers = new Set([
  "client",
  "envelope",
  "filters",
  "keyword-metrics",
  "llm-models",
  "pricing",
  "request-slots",
  "researchScopeFilters",
  "serp-location-validate",
  "serp-locations",
  "shared",
]);

export const billingImports = restrictImports((module, names) => {
  if (module === "autumn-js" || module.startsWith("autumn-js/"))
    return "Use the server billing helpers. Only the Autumn client module may load the SDK.";
  if (
    (module === "@/server/lib/provider-access" &&
      names.some((n) => n === "getDataforseoFetch" || n === "*")) ||
    (module.startsWith(provider) &&
      !helpers.has(module.slice(provider.length)) &&
      names.some((n) => !/Schema$|^[A-Z0-9_]+$/.test(n)))
  )
    return "Use createDataforseoClient with organization billing context. Import free task collectors from @/server/lib/dataforseo.";
});
