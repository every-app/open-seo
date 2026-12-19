#!/usr/bin/env node
// Builds the zip a maintainer uploads to the ChatGPT plugin directory.
//
// OpenAI has no API or CLI for plugins: upload the zip by hand at
// platform.openai.com/plugins, then publish once the automated scans pass.
// ChatGPT reads only the Codex manifest, so the zip holds the contents of
// plugins/openseo without the Claude and Cursor manifests or the README.
//
// Usage: pnpm chatgpt:zip
// Writes dist/openseo-chatgpt-plugin-<version>.zip, named with the Codex
// manifest's version, and prints its absolute path.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const pluginDir = join(repoRoot, "plugins/openseo");
const leaveOut = [".claude-plugin/", ".cursor-plugin/", "README.md"];

// Files git tracks, so a Finder .DS_Store or an editor backup never ships.
const files = execFileSync("git", ["ls-files", "-z"], {
  cwd: pluginDir,
  encoding: "utf8",
})
  .split("\0")
  .filter((file) => file && !leaveOut.some((path) => file.startsWith(path)));

const manifest = JSON.parse(
  readFileSync(join(pluginDir, ".codex-plugin/plugin.json"), "utf8"),
);
const { version } = manifest;
const prompts = manifest.interface.defaultPrompt;
const missing = [
  manifest.skills,
  manifest.mcpServers,
  manifest.interface.logo,
  manifest.interface.composerIcon,
].filter((path) => !files.some((file) => file.startsWith(normalize(path))));

if (!/^\d+\.\d+\.\d+$/.test(version)) {
  fail(`version "${version}" is not semver, like 1.0.35.`);
}
if (prompts.length > 3) {
  fail(
    `interface.defaultPrompt has ${prompts.length} prompts; the plugin portal takes at most 3.`,
  );
}
if (missing.length > 0) {
  fail(
    `plugin.json points at ${missing.join(", ")}, which git doesn't track in plugins/openseo.`,
  );
}

const zipPath = join(repoRoot, "dist", `openseo-chatgpt-plugin-${version}.zip`);
const entries = Object.fromEntries(
  files.map((file) => [file, readFileSync(join(pluginDir, file))]),
);
mkdirSync(join(repoRoot, "dist"), { recursive: true });
writeFileSync(zipPath, zipSync(entries));
console.log(zipPath);

function fail(problem) {
  console.error(`Not building the ChatGPT zip: ${problem}`);
  process.exit(1);
}
