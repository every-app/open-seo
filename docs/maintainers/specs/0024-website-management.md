# Website management

## Status

Accepted.

## What it does

- Project settings → Integrations has a Website management section, where a member signs in to WordPress or Webflow and picks one site. It is available on the hosted app, behind its own feature flag, to members who have the in-app agent.
- The in-app agent can then read that site from the inside: pages and posts with their drafts, page and SEO settings, images and their alt text, and Webflow collections. It uses this where a crawl falls short, such as unpublished drafts and settings.
- WordPress covers sites on WordPress.com, and self-hosted sites connected through Jetpack.
- A connection belongs to one member in one project. Teammates neither see nor use it, because it carries that member's own rights on the site.
- Asked for a change, the agent suggests it on a card under its reply, with the old and new values. Page content is shown the way it reads, without loading its images. When that would hide part of the change, such as a script, an embed or a link that now goes elsewhere, the card shows the code. The member applies or declines it there. Nothing on the site changes before that click.
- On WordPress it can suggest edits to a page or post, its title tag and meta description, a new draft, publishing a draft, and image alt text. On Webflow it can suggest a page's plain text and settings, collection items, new draft items and image alt text. The card says so when a change is to a draft, or waits for the next publish in Webflow. For anything else, the agent gives the exact text to paste.
- When a request needs data the project doesn't have, the agent can show a card to connect Search Console, analytics or a website. It only offers what is missing and what the member is allowed to connect.

## How it works

**Sign-in.** Both companies run a hosted MCP server with OAuth. OpenSEO registers itself as a public client for each sign-in and uses PKCE. The sign-in in progress is stored, encrypted, under a single-use state that expires after ten minutes, and it only completes for the member who started it. An existing connection keeps working until the new sign-in succeeds.

**Data.** `website_connections` has one row per project, member and provider: the encrypted sign-in and the chosen site's ID, name and address. It is deleted with the project or the member, and when a member leaves the organization. Access tokens last about an hour. A refreshed token is saved only over the one it replaced, so a slow request can't undo a newer sign-in. When the provider refuses to refresh, the saved sign-in is cleared and the settings page asks for a new one. Disconnecting deletes the row, then asks the provider to revoke the token.

**One site.** A sign-in can reach every site on the account, so OpenSEO enforces the choice itself. No tool accepts a site from the model. WordPress takes the site on every call, and OpenSEO always sends the chosen one. Webflow looks pages and collections up by ID alone, so OpenSEO checks that each belongs to the chosen site before reading it.

**Tools.** The agent gets a short list of OpenSEO's own tools, and each maps to one fixed read on the provider's server. They are found through the agent's tool search, so they add nothing to a chat that doesn't need them. Long results come in parts, because a page's markup can be very large. What a site returns is treated as untrusted data, like any web page.

**Suggesting a change.** A tool that suggests a change only reads. It works out the old and new values and saves them, with the tool's input, in `website_changes`. Each row belongs to the reply it was suggested in, so it is private to that member's chat and deleted with it. The next replies are told what became of recent changes, so the agent doesn't have to guess.

**Applying it.** Only the member's click applies a change. The server claims the change first, so two clicks or two tabs can't apply it twice. It then reads the site again and works out the same change from the saved input. If the result differs from what the card showed, nothing is sent and the card says the page changed. An edit to body text replaces one exact passage that must appear once, so the rest of the page is kept as it is now, not as it was when the agent read it.

**Text on Webflow pages.** Webflow replaces all the text an element holds, which would drop a link or bold words inside it. So OpenSEO only changes a heading, paragraph, text block, button or link that holds one unformatted text. It leaves out rich text blocks, and shared components, which can appear on many pages. For those, the agent gives the text to paste.

**When it fails.** If the site can't be read first, nothing was sent, so the card says why and keeps its buttons. If the provider stops responding after the change was sent, or saves only part of it, the card says it isn't known whether the change saved. OpenSEO never retries by itself.

**What holds the line.** Webflow publishes no scopes to choose from. WordPress.com only lets an app read pages with its `global` scope, which covers the member's whole account. So either sign-in allows far more than the agent may do. The limit is in OpenSEO: the agent has no tool that sends a change, and the code that does runs only from the member's click. WordPress.com adds its own: it refuses a change unless the call says the user confirmed it, and it keeps each kind of edit off until the member turns it on. OpenSEO passes on its link for that.

## Alternatives considered

- Passing the provider's own MCP tools to the agent: no code per provider, but Webflow's tool list alone is larger than a whole chat, its tools mix reads with writes, and the model would choose the site.
- Any MCP server by address: covers more hosts, but OpenSEO couldn't tell reads from writes or hold the agent to one site.
- One connection for the whole project, like analytics: less setup for a team, but every member's agent would act with one person's rights on the site.
- WordPress application passwords: they work without Jetpack, but the member has to create one in the site's admin and paste a credential that never expires.
- Each provider's REST API: a separate integration and app review for each, for the same reads.
- Letting the agent apply changes and ask in the chat first: less to build, but a model would decide what counts as a yes, and text on a page could talk it into one.
- Saving the finished request and sending that on approval: no second read, but it would overwrite edits made in the meantime.
- Publishing a whole Webflow site from the chat: page settings would go live at once, but so would every unfinished edit by anyone on the team.
