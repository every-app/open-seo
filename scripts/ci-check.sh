#!/bin/sh
set -eu

pnpm format:check
knip
pnpm db:check
pnpm db:check:pg-migrations
# `pnpm lint` reports type errors too, but only in the files it lints. These
# runs stay as the reference and cover the rest, such as scripts/.
tsc --noEmit -p tests/badseo/tsconfig.json
tsc --noEmit -p src/report-widgets
tsc --noEmit
pnpm lint

pnpm sync-plugin-skills
changes=$(git status --porcelain -- plugins/openseo/skills)
if [ -n "$changes" ]; then
  printf '%s\n' 'Commit the updated plugin skills.' "$changes" >&2
  exit 1
fi
