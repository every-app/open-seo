import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";

const user = { id: 41898282, login: "github-actions[bot]", type: "Bot" };
const deployed = {
  user,
  updated_at: "2026-01-01T00:00:00Z",
  body:
    "**Preview deployed** (stage `pr-42`): https://open-seo-pr-42.example.workers.dev\n_Updated for " +
    "a".repeat(40) +
    ". Torn down automatically when this PR closes._",
};

function marker(pages: unknown[][], reopened = "", number = "42") {
  return spawnSync(
    process.execPath,
    ["scripts/previous-preview.mjs", number, reopened],
    {
      input: JSON.stringify(pages),
      encoding: "utf8",
    },
  );
}

describe("retiring existing previews", () => {
  it("outputs only the event's stage for the bot marker on a later page", () => {
    const result = marker([[], [deployed]]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("stage=pr-42\n");
    expect(result.stderr).toBe("");
  });

  it.each([
    { name: "no comments", comments: [] },
    {
      name: "copied text",
      comments: [{ ...deployed, user: { ...user, id: 1 } }],
    },
    {
      name: "another PR",
      comments: [
        { ...deployed, body: deployed.body.replaceAll("pr-42", "pr-420") },
      ],
    },
    {
      name: "mismatched worker",
      comments: [
        {
          ...deployed,
          body: deployed.body.replace("open-seo-pr-42", "open-seo-pr-41"),
        },
      ],
    },
    {
      name: "extra output",
      comments: [{ ...deployed, body: deployed.body + "\nstage=another" }],
    },
    {
      name: "reopened",
      comments: [deployed],
      reopened: "2026-02-01T00:00:00Z",
    },
    {
      name: "already destroyed",
      comments: [
        {
          ...deployed,
          updated_at: "2026-02-01T00:00:00Z",
          body: "**Preview destroyed** (stage `pr-42`).",
        },
        deployed,
      ],
    },
  ])("leaves stages alone for $name", ({ comments, reopened }) => {
    const result = marker([comments], reopened);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
  });

  it("rejects non-numeric stage inputs", () => {
    const result = marker([[deployed]], "", "42\nstage=another");
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
  });

  it("keeps preview creation and updates out of PR workflows", () => {
    for (const file of readdirSync(".github/workflows")) {
      if (!/\.ya?ml$/.test(file)) continue;
      const raw = readFileSync(`.github/workflows/${file}`, "utf8");
      if (!/\bpull_request(?:_target)?\b/.test(raw)) continue;
      expect(raw, file).not.toContain("deploy:preview");
      if (file !== "preview-cleanup.yml") {
        expect(raw, file).not.toContain("secrets.ENV_PREVIEW");
      }
    }
  });

  it("runs only on closure using trusted base code and gates all credentialed steps", () => {
    const raw = readFileSync(".github/workflows/preview-cleanup.yml", "utf8");
    const workflow = z
      .object({
        on: z.unknown(),
        jobs: z.object({
          cleanup: z.object({
            if: z.string(),
            steps: z.array(
              z.object({
                uses: z.string().optional(),
                if: z.string().optional(),
                run: z.string().optional(),
                env: z.record(z.string(), z.string()).optional(),
                with: z.unknown().optional(),
              }),
            ),
          }),
        }),
      })
      .parse(parse(raw));
    expect(workflow.on).toEqual({
      pull_request_target: { types: ["closed"], branches: ["main"] },
    });
    const job = workflow.jobs.cleanup;
    expect(job.if).toContain(
      "github.repository == 'every-app/private-open-seo'",
    );
    expect(job.if).toContain("github.event.repository.private");
    expect(job.if).toContain(
      "github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(job.steps[0].with).toEqual({
      ref: "${{ github.sha }}",
      "persist-credentials": false,
    });
    for (const step of job.steps) {
      if (step.uses) expect(step.uses).toMatch(/@[a-f0-9]{40}$/);
      if (step.env?.ENV_PREVIEW || step.run?.includes("destroy:preview"))
        expect(step.if).toBe("steps.previous.outputs.stage != ''");
    }
    const cleanup = job.steps.at(-1);
    expect(cleanup?.run).toContain(
      'pnpm destroy:preview --stage "$STAGE" --yes',
    );
    expect(cleanup?.env?.STAGE).toBe("${{ steps.previous.outputs.stage }}");
    // gh refuses to combine --slurp with --jq. Either failed read must
    // stop the step before it publishes a stage.
    const lookup = job.steps.find((step) => step.run?.includes("gh api"))?.run;
    expect(lookup).toContain("set -euo pipefail");
    expect(lookup).not.toMatch(/--slurp.*--jq/);
    expect(raw).not.toContain("pull_request.head.sha");
  });
});
