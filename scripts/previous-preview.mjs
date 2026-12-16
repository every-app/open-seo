import { readFileSync } from "node:fs";

// Never use a stage or URL from a comment. Only the event number can
// become part of a command, and the only possible output is stage=pr-N.
const [number, reopenedAt] = process.argv.slice(2);
if (!/^[1-9][0-9]*$/.test(number)) throw new Error("Invalid PR number");
const stage = `pr-${number}`;
const deployed = `**Preview deployed** (stage \`${stage}\`): https://open-seo-${stage}.`;
const destroyed = `**Preview destroyed** (stage \`${stage}\`).`;
const suffix =
  /^[a-z0-9-]+\.workers\.dev\n_Updated for [a-f0-9]{40}\. Torn down automatically when this PR closes\._$/;

// The previous workflow edited its last comment or created a new one.
// A newer teardown or a reopen without a new deployment retires the marker.
const pages = JSON.parse(readFileSync(0, "utf8"));
let latest;
for (const page of pages) {
  for (const comment of page) {
    const { user, body, updated_at } = comment;
    if (
      user?.id !== 41898282 ||
      user.login !== "github-actions[bot]" ||
      user.type !== "Bot" ||
      !updated_at ||
      updated_at <= reopenedAt ||
      !(body === destroyed || body?.startsWith(deployed))
    )
      continue;
    if (
      !latest ||
      updated_at > latest.updated_at ||
      (updated_at === latest.updated_at && body === destroyed)
    )
      latest = comment;
  }
}

if (
  latest?.body.startsWith(deployed) &&
  suffix.test(latest.body.slice(deployed.length))
) {
  console.log(`stage=${stage}`);
}
