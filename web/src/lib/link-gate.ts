import { env } from "cloudflare:workers";
import { z } from "zod";

/**
 * A link gate (/r/<slug>) sends people on to a page once they paste the link
 * of an X post it accepts, so the page is only reached from those posts.
 * Each gate is one JSON value in the LINK_GATES namespace, keyed by its slug
 * (docs/maintainers/link-gates.md), so a new post can be accepted without a
 * deploy.
 */
const linkGateSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  destination: z.string().url(),
  /** Status IDs of the X posts whose links unlock the gate. */
  posts: z.array(z.string().regex(/^\d+$/)).min(1),
});

type LinkGate = z.infer<typeof linkGateSchema>;

type JsonKv = { get(key: string, type: "json"): Promise<unknown> };

const SLUG = /^[a-z0-9-]{1,64}$/;

export async function readLinkGate(slug: string): Promise<LinkGate | null> {
  if (!SLUG.test(slug)) return null;
  const kv = (env as unknown as { LINK_GATES: JsonKv }).LINK_GATES;
  const value = await kv.get(slug, "json");
  return value === null ? null : linkGateSchema.parse(value);
}
