import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const backupScript = fileURLToPath(new URL("./backup.mjs", import.meta.url));

function runBackup(cwd: string, destination: string) {
  return spawnSync(process.execPath, [backupScript, "backup", destination], {
    cwd,
    encoding: "utf8",
    // These tests exercise the filesystem before Docker. Hide the host CLI.
    env: { ...process.env, PATH: cwd },
  });
}

it("creates missing parent directories for the first backup", ({
  onTestFinished,
}) => {
  const cwd = mkdtempSync(join(tmpdir(), "openseo-backup-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const destination = join("backups", "monthly", "before-update");

  const result = runBackup(cwd, destination);

  // Reaching the Docker step proves the local filesystem setup succeeded.
  expect(result.stderr).toContain("spawnSync docker ENOENT");
  expect(statSync(join(cwd, destination)).isDirectory()).toBe(true);
});

it("refuses an existing backup destination and preserves its files", ({
  onTestFinished,
}) => {
  const cwd = mkdtempSync(join(tmpdir(), "openseo-backup-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const destination = join("backups", "before-update");
  mkdirSync(join(cwd, destination), { recursive: true });
  const manifest = join(cwd, destination, "manifest.json");
  writeFileSync(manifest, "original backup");

  const result = runBackup(cwd, destination);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("EEXIST");
  expect(readFileSync(manifest, "utf8")).toBe("original backup");
});
