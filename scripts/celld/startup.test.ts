import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it.each(["run", "init"])(
  "%s.sh gives curl the storage keys on stdin, not in its arguments",
  (script) => {
    const dir = mkdtempSync(join(tmpdir(), "standalone-"));
    try {
      const stubs = {
        getconf: "echo 4096",
        node: "",
        install: "",
        celld: "",
        // Only the bucket request reads a config; the others go to the runtime.
        curl: `case "$*" in *storage.invalid*) echo "$*" >args; cat >config; echo 200;; esac`,
      };
      for (const [name, body] of Object.entries(stubs))
        writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o700 });

      const result = spawnSync(
        "sh",
        [join(process.cwd(), `deploy/standalone/${script}.sh`)],
        {
          cwd: dir,
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${dir}:/usr/bin:/bin`,
            AWS_ACCESS_KEY_ID: "test-id",
            AWS_SECRET_ACCESS_KEY: String.raw`test "secret\ value`,
            AWS_REGION: "us-east-1",
            S3_ENDPOINT: "http://storage.invalid",
            CELLD_BUCKET: "openseo",
          },
        },
      );

      expect(result.status).toBe(0);
      expect(readFileSync(join(dir, "args"), "utf8")).not.toMatch(
        /test-id|secret/,
      );
      expect(readFileSync(join(dir, "config"), "utf8").trim()).toBe(
        String.raw`user = "test-id:test \"secret\\ value"`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
