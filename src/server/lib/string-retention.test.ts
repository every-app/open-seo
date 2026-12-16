import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("retained string memory", () => {
  it("releases the large source behind scraped text", () => {
    // Measure the memory held by queued pages outside Vitest's heap.
    const result = spawnSync(
      process.execPath,
      [
        "--expose-gc",
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `
          import assert from "node:assert/strict";
          import { readSite } from ${JSON.stringify(new URL("./scrape.ts", import.meta.url).href)};
          const title = "Example memory regression 🌱";
          globalThis.fetch = async () => {
            const bytes = new TextEncoder().encode(
              "<title>" + title + "</title><body>" +
              "sample words ".repeat(100_000) + "</body>");
            let offset = 0;
            return new Response(new ReadableStream({
              pull(controller) {
                if (offset >= bytes.length) return controller.close();
                controller.enqueue(bytes.subarray(offset, offset + 65536));
                offset += 65536;
              },
            }), { headers: { "content-type": "text/html" } });
          };
          const makeResult = async () => {
            // Documentation-only IP avoids DNS; fetch is fully stubbed.
            const result = await readSite("https://192.0.2.1/example", 1);
            assert.equal(result.blocked, false);
            assert.equal(result.pages[0].title, title);
            assert.ok(result.pages[0].text.length <= 4000);
            return result;
          };
          const collect = async () => {
            await new Promise(resolve => setTimeout(resolve, 0));
            globalThis.gc();
            globalThis.gc();
            const { heapUsed, external } = process.memoryUsage();
            return heapUsed + external;
          };
          await makeResult();
          const before = await collect();
          const results = [];
          for (let i = 0; i < 40; i++) results.push(await makeResult());
          const retained = (await collect()) - before;
          assert.equal(results.length, 40);
          assert.ok(retained < 16 * 1024 * 1024,
            "Scrape retained " + retained + " bytes of source strings");
        `,
      ],
      { encoding: "utf8", timeout: 20_000 },
    );

    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
  }, 25_000);
});
