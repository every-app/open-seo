import { readFileSync } from "node:fs";
import { parse } from "jsonc-parser";
import type { Plugin } from "vite";
import { z } from "zod";

const manifest = z.object({
  workflows: z.array(z.object({ binding: z.string(), class_name: z.string() })),
  durable_objects: z.object({
    bindings: z.array(z.object({ name: z.string(), class_name: z.string() })),
  }),
  services: z
    .array(z.object({ binding: z.string(), entrypoint: z.string().optional() }))
    .optional(),
});

function readBindings(file: string) {
  const config = manifest.parse(parse(readFileSync(file, "utf8")));
  return new Map([
    ...config.workflows.map(
      (w) => [`workflow ${w.binding}`, w.class_name] as const,
    ),
    ...config.durable_objects.bindings.map(
      (d) => [`object ${d.name}`, d.class_name] as const,
    ),
    ...(config.services ?? []).map(
      (s) => [`service ${s.binding}`, s.entrypoint] as const,
    ),
  ]);
}

// celld combines the hosted workers in one module. A binding must exist
// both in the standalone manifest and as an export of the packaged entry.
export function standaloneBindings(): Plugin {
  const standalone = readBindings("wrangler.standalone.json");
  for (const file of ["wrangler.jsonc", "wrangler.audit.jsonc"]) {
    for (const [name, className] of readBindings(file)) {
      const target = standalone.get(name);
      if (!target || (className && className !== target)) {
        throw new Error(
          `Declare ${name} from ${file} in wrangler.standalone.json${className ? " as " + className : ""}.`,
        );
      }
    }
  }
  return {
    name: "standalone-bindings",
    apply: "build",
    generateBundle(_, bundle) {
      if (this.environment.name !== "ssr") return;
      const entry = bundle["index.js"];
      if (entry?.type !== "chunk")
        this.error("Missing standalone server entry index.js.");
      for (const [name, className] of standalone) {
        if (className && !entry.exports.includes(className))
          this.error(
            `Export ${className} from src/standalone-server.ts for ${name}.`,
          );
      }
    },
  };
}
