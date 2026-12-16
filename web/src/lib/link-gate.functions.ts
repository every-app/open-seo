import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { readLinkGate } from "@/lib/link-gate";
import { postIdFromLink } from "@/lib/x-post-link";

/** What the gate's page shows. The destination stays on the server until unlocked. */
export const getLinkGate = createServerFn({ method: "GET" })
  .inputValidator((slug: string) => slug)
  .handler(async ({ data: slug }) => {
    const gate = await readLinkGate(slug);
    if (!gate) throw notFound();
    return { title: gate.title, description: gate.description };
  });

/** The destination when the pasted text holds the link of an accepted post, else null. */
export const unlockLinkGate = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ slug: z.string(), link: z.string().max(2000) }).parse,
  )
  .handler(async ({ data }) => {
    const gate = await readLinkGate(data.slug);
    if (!gate) throw notFound();
    const postId = postIdFromLink(data.link);
    return postId && gate.posts.includes(postId) ? gate.destination : null;
  });
