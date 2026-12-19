# Link gates

`openseo.so/r/<slug>` is a link we put in an X post. The page asks the visitor
to copy that post's link (Share, then Copy link) and paste it in. If the pasted
link is one of the gate's accepted posts, the page sends them to the gate's
destination. The destination is only sent to the browser after a match.

Each gate is one JSON value in the website worker's `LINK_GATES` KV namespace,
keyed by its slug (lowercase letters, digits and dashes):

```json
{
  "title": "The AEO playbook",
  "description": "How to get recommended by ChatGPT, Claude, Gemini and Google AI.",
  "destination": "https://openseo.so/...",
  "posts": ["2130000000000000000"]
}
```

`posts` holds the status IDs of the accepted posts: the number after
`/status/` in the post's URL. A link from any account (`x.com/<handle>/status/<id>`,
`twitter.com/...` or `x.com/i/web/status/<id>`) matches on that ID.

## Adding a gate or a post

The namespace has no id in `web/wrangler.jsonc`: wrangler created it on the
first deploy. Find its id, then write the whole value (a write replaces it):

```sh
cd web
npx wrangler kv namespace list
npx wrangler kv key put --namespace-id <id> --remote aeo "$(cat aeo.json)"
```

Changes reach the site within a minute (KV's cache). A post goes live before
its ID can be added, so add it right after posting. Until then, pasting that
post's link shows the "doesn't work" error.

The preview worker (`env.preview`) has its own namespace. Locally, write with
`--binding LINK_GATES --local` from `web/` and the dev server reads it.

Unlocks are counted as the Plausible goal "Link unlocked", with the slug in
the `gate` property.
