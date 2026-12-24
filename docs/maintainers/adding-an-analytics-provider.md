# Adding an analytics provider

How to add a provider such as Matomo next to Google Analytics, PostHog, Umami, Plausible and Rybbit. The design is in `specs/0023-analytics-providers.md`; this is the checklist.

## What is shared and what each provider writes

Shared, and normally left alone:

- **Choosing the active provider.** `AnalyticsConnectionService` lists each connected provider and picks the active one. The settings table, the dashboard's connect card and the provider order come from `ANALYTICS_PROVIDER_ORDER` and `ANALYTICS_PROVIDER_LABELS` in `src/shared/analytics.ts`.
- **Storage.** API-key providers share `analytics_key_connections`: host, encrypted key and hint, the provider's site id and name, and its time zone, with one row per project and provider. A new key-based provider needs no migration. Member removal, account erasure and workspace merges already cover the table.
- **Keys and addresses.** `apiKeyEncryption.ts` encrypts keys with `BETTER_AUTH_SECRET`. `screenSelfHostedOrigin` (in `selfHostedOrigin.ts`) screens a self-hosted address; send requests to it with `publicFetch` and `redirect: "manual"`.
- **Every App gateway.** `gatewayAnalytics.ts` says whether the gateway holds the keys, whether it holds one for a provider, and gives the fetch that adds it. The gateway capability has the provider's own id.
- **Reports.** `keyProviderReports.ts` reads the saved connection, checks paging, and builds the result envelope (`pagedReport`) the MCP text renders.
- **Settings card.** `ApiKeyConnectionCard` shows the connection, the setup warnings, and the change and disconnect actions. A provider passes its logo, connection query and setup steps.
- **Errors.** Clients throw the classes in `analyticsApiErrors.ts`. `mapApiKeyProviderError` turns them into the shared report codes, and `setupProblem` into the `AnalyticsSetupProblem` that setup forms explain.
- **MCP tool descriptions.** They don't name providers. Keep it that way: changing a published tool's description triggers a re-review in the ChatGPT app directory and a notice to Anthropic's directory.

Written for each provider:

- An API client in `src/server/lib/`.
- A reporting service for the four reports: organic overview, organic landing pages, traffic acquisition, and conversions. Build grouped reports with `pagedReport`, with the provider's own `dimensions` and `metrics` and a `definition` that says how the provider decides what counts as organic search. The overview returns `current`, `previous`, `comparison` and a `trend` (PostHog's, Umami's, Plausible's and Rybbit's are the references). The MCP text output already renders both.
- A connect service: list the sites a key can see (or take the site from the member where the provider can't list them, as with Plausible), check the key can read the chosen one, save it, and make the provider active.
- Setup steps for `ApiKeyConnectionCard`, and server functions, like Umami's.
- A docs page in `web/content/docs/`.

## Steps

1. **Check the fit.** Answer these from the provider's API docs (and its source, if it's open source) before writing code:
   - auth, Cloud and self-hosted hosts, and whether keys can be read-only;
   - an endpoint that lists sites, with a time zone;
   - how it defines organic search, and whether that is a filter or only a breakdown;
   - organic entry pages, with their metrics;
   - breakdowns by channel, source/medium and campaign;
   - conversions or goals, filtered to organic traffic and split by landing page;
   - paging, rate limits and the longest date range;
   - whether it works with plain `fetch` from a Worker.

   Write down what it can't do. Those gaps decide which options its reports refuse.

2. **Add the enum value** to `AnalyticsProvider`, with its labels and its place in the order. TypeScript then lists every map that needs an entry:
   - `ANALYTICS_PROVIDER_ADAPTERS`: the connection, dashboard metrics, organic landing pages and the business-value metric for search opportunities.
   - The provider maps of the four MCP tools, and the search-opportunity columns, in `analytics-tools.ts`.
   - The client's `ANALYTICS_PROVIDERS` (name, logo, change and disconnect actions, and the connection query to refresh) and `PROVIDER_CARDS`.
3. **Write the client, reports and connect service**, mapping errors with `mapApiKeyProviderError`. Refuse an option the provider can't support with `OptionUnsupported` instead of ignoring it.
4. **Test at the entry points:** report queries and paging, error mapping, connecting (key encrypted, nothing saved on failure), and one MCP tool dispatching to the provider. Follow the Testing section of `AGENTS.md`.
5. **Update the Every App config, Docker and docs.** If the Every App gateway offers the provider as a capability, declare it in `everyapp.config.ts`. If it doesn't, leave it out, since a deploy refuses a capability the gateway doesn't know, and pass `gatewaySettings={null}` to `ApiKeyConnectionCard` (Rybbit is the reference). Say in the docs page whether the Docker edition can reach self-hosted instances (it can't: its gateway carries crawler GETs only).
6. **Prove it with a real account.** Run all four MCP tools against a real site, then compare the totals with the provider's own dashboard or API.

Adding a provider adds no MCP tools, so it needs no plugin version bump.
