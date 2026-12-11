# Adding an analytics provider

How to add a provider such as Umami, Plausible or Matomo next to Google Analytics and PostHog. The design is in `specs/0023-analytics-providers.md`; this is the checklist.

## What is shared and what each provider writes

Shared, and normally left alone:

- **Choosing the active provider.** `AnalyticsConnectionService` lists each connected provider and picks the active one. The settings table, the dashboard's connect card and the provider order come from `ANALYTICS_PROVIDER_ORDER` and `ANALYTICS_PROVIDER_LABELS` in `src/shared/analytics.ts`.
- **Storage.** API-key providers share `analytics_key_connections`: host, encrypted key and hint, the provider's site id and name, and its time zone, with one row per project and provider. A new key-based provider needs no migration. Member removal, account erasure, workspace merges and Every App transfers already cover the table.
- **Keys and addresses.** `apiKeyEncryption.ts` encrypts keys with `BETTER_AUTH_SECRET`. `screenSelfHostedOrigin` (in `selfHostedOrigin.ts`) screens a self-hosted address; send requests to it with `publicFetch` and `redirect: "manual"`.
- **Errors.** Clients throw the classes in `analyticsApiErrors.ts`. `mapApiKeyProviderError` turns them into the shared report codes, and `setupProblem` into the `AnalyticsSetupProblem` that setup forms explain.
- **MCP tool descriptions.** They don't name providers. Keep it that way: changing a published tool's description triggers a re-review in the ChatGPT app directory and a notice to Anthropic's directory.

Written for each provider:

- An API client in `src/server/lib/`.
- A reporting service for the four reports: organic overview, organic landing pages, traffic acquisition, and conversions. Return the shape PostHog's reporting service returns: `source` (`provider`, `host`, `id`, `name`), `request` with the provider's own `dimensions` and `metrics`, `rows`, paging, and a `definition` that says how the provider decides what counts as organic search. The MCP text output already renders that shape.
- A connect service: list the sites a key can see, check the key can read the chosen one, save it, and make the provider active.
- A setup card and server functions, like PostHog's.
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
5. **Update the Every App config, Docker and docs.** If the Every App gateway offers the provider as a capability, declare it in `everyapp.config.ts`. Say in the docs page whether the Docker edition can reach self-hosted instances (it can't: its gateway carries crawler GETs only).
6. **Prove it with a real account.** Run all four MCP tools against a real site, then compare the totals with the provider's own dashboard or API.

Adding a provider adds no MCP tools, so it needs no plugin version bump.
