import { parse } from "yaml";
import { z } from "zod";

const sources = import.meta.glob<string>("/plugins/openseo/skills/*/SKILL.md", {
  query: "?raw",
  import: "default",
  eager: true,
});
const metadata = z.object({ name: z.string(), description: z.string() });
export const skills = Object.values(sources).map((source) => {
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  if (!header) throw new Error("Missing OpenSEO skill metadata");
  const { name, description } = metadata.parse(parse(header[1]));
  return { name, description, body: source.slice(header[0].length).trim() };
});
