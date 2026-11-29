import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it.skipIf(process.platform === "win32")(
  "lets Compose interpret the configured file list and separator",
  ({ onTestFinished }) => {
    const cwd = mkdtempSync(join(tmpdir(), "openseo-backup-compose-"));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

    writeFileSync(
      join(cwd, "docker"),
      `#!/bin/sh
test "$COMPOSE_FILE" = 'compose.yaml|compose.build.yaml' &&
test "$COMPOSE_PATH_SEPARATOR" = '|' &&
test "$1" = compose &&
test "$2" != -f
`,
      { mode: 0o700 },
    );

    const backupScript = fileURLToPath(
      new URL("./backup.mjs", import.meta.url),
    );
    const result = spawnSync(
      process.execPath,
      [backupScript, "backup", "backup"],
      {
        cwd,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: cwd,
          COMPOSE_FILE: "compose.yaml|compose.build.yaml",
          COMPOSE_PATH_SEPARATOR: "|",
        },
      },
    );

    expect(result.stderr).toContain("Create the Compose deployment first");
  },
);
