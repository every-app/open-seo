# Umami and Plausible

Connecting Umami or Plausible lets OpenSEO read a project's search traffic from
your own analytics instead of Google Analytics. The connection is optional,
read-only, and one site per project. Google Analytics can stay connected next to
it; the two use separate tools.

## What you'll need

- An Umami or Plausible server OpenSEO can reach over the internet. Addresses on
  a private network, such as `localhost` or `192.168.x.x`, are refused.
- `BETTER_AUTH_SECRET` set on the OpenSEO deployment (at least 32 characters).
  It encrypts the saved password or API key.

## Umami

1. In Umami, open **Websites**, pick the site, and copy the **Website ID** from
   its settings.
2. Use an Umami account that can see the site. A user with the **View only**
   role is enough.
3. In OpenSEO, open the project's **Settings → Integrations**, choose
   **Umami**, and enter the server address, the username, the password, and the
   website ID.

OpenSEO signs in with `/api/auth/login` on every request and reads
`/api/websites/:id/stats` and `/metrics`. Tested against Umami v3. Entry pages
need a version that supports the `entry` metrics type.

Umami filters by referrer per event, so pageviews, bounce rate, and visit
duration would only describe the landing hit. OpenSEO returns them as `null` for
Umami and reports visitors and visits, which are whole-session counts.

## Plausible

1. In Plausible, open **Settings → API keys** and create a **Stats API** key.
2. Note the site's domain exactly as Plausible shows it.
3. In OpenSEO, open the project's **Settings → Integrations**, choose
   **Plausible**, and enter the server address (`https://plausible.io` for the
   hosted service), the API key, and the site domain.

OpenSEO uses the Stats API v2 (`POST /api/v2/query`) and the `Organic Search`
channel. A self-hosted Plausible that predates v2 answers with 404, and OpenSEO
falls back to the v1 endpoints, filtering on the search-engine sources it finds
in the date range.

## Connecting from an agent

`list_privacy_analytics_sites` shows the sites a login can read (Umami always;
Plausible only when the server offers its Sites API, otherwise take the domain
as given). `set_privacy_analytics_connection` then tests the credentials and
saves them exactly as the Integrations page does. Both need permission to
manage integrations, and the credentials are never returned.

## What agents get

| Tool                                          | Returns                                                                                                                                                                                                                                       |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_privacy_analytics_organic_overview`      | Visitors, visits, pageviews, bounce rate, and visit duration from search engines, against the previous period, with a per-engine breakdown. AI assistants (ChatGPT, Perplexity, Gemini, Copilot) are listed apart and left out of the totals. |
| `get_privacy_analytics_organic_landing_pages` | The pages visitors enter on from a search engine, most visitors first.                                                                                                                                                                        |

Both default to the last 28 complete UTC days and use no credits. They answer for
whichever of Umami or Plausible the project is connected to.

Search engines are recognised by name: Google, Bing, DuckDuckGo, Yahoo, Ecosia,
Yandex, Baidu, Brave, Qwant, Kagi, and Startpage.

## Security

- The password or API key is encrypted with `BETTER_AUTH_SECRET` before it is
  stored, is never returned to the browser, and is not logged. If you rotate
  `BETTER_AUTH_SECRET`, connect again.
- The server address is checked on every request, redirects are not followed,
  and requests time out after 15 seconds.
- Use a read-only account or key. OpenSEO never writes to your analytics.
