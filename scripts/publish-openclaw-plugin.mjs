#!/usr/bin/env node
// Publishes the OpenSEO plugin to ClawHub for OpenClaw users.
//
// ClawHub takes a folder with exactly one plugin manifest, and plugins/openseo
// has three (Claude, Codex, Cursor). This stages a copy with only the Claude
// manifest, lays the OpenClaw-specific files in plugins/openclaw over it, and
// marks the MCP server as OAuth so OpenClaw shows a Sign in button.
//
// Usage: pnpm openclaw:publish [--dry-run]
// Run `npx clawhub@0.27.0 login` first. ClawHub never accepts a version twice,
// so this publishes the version in plugins/openseo/.claude-plugin/plugin.json.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const pluginDir = join(repoRoot, "plugins/openseo");
const openclawDir = join(repoRoot, "plugins/openclaw");
const otherManifests = [".codex-plugin", ".cursor-plugin"];

const stageDir = mkdtempSync(join(tmpdir(), "openseo-clawhub-"));
try {
  cpSync(pluginDir, stageDir, {
    recursive: true,
    dereference: true,
    filter: (source) =>
      !otherManifests.some((name) => source === join(pluginDir, name)),
  });
  cpSync(openclawDir, stageDir, { recursive: true });

  updateJson(join(stageDir, ".mcp.json"), (mcp) => {
    mcp.mcpServers.openseo.auth = "oauth";
  });
  // OpenClaw titles the plugin with this name and lowercases it for the id.
  const { version } = updateJson(
    join(stageDir, ".claude-plugin/plugin.json"),
    (manifest) => {
      manifest.name = "OpenSEO";
    },
  );

  execFileSync(
    "pnpm",
    [
      "dlx",
      "clawhub@0.27.0",
      "package",
      "publish",
      stageDir,
      "--family",
      "bundle-plugin",
      "--owner",
      "everyapp",
      "--name",
      "@everyapp/openseo",
      "--display-name",
      "OpenSEO",
      "--version",
      version,
      ...process.argv.slice(2),
    ],
    { stdio: "inherit" },
  );
} finally {
  rmSync(stageDir, { recursive: true, force: true });
}

function updateJson(path, update) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  update(data);
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
  return data;
}
