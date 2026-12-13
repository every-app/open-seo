import { formatRelativeTime } from "@/client/lib/relative-time";
import type { ContextAuthor } from "@/types/schemas/projectContext";

const AUTHOR_LABELS: Record<ContextAuthor, string> = {
  user: "you",
  sam: "Sam", // Attribution on entries saved before retirement.
  mcp: "your AI client",
};

/** "Updated by you · 2 hours ago": who last wrote a piece of context. */
export function provenance(by: ContextAuthor, at?: string): string {
  return at
    ? `Updated by ${AUTHOR_LABELS[by]} · ${formatRelativeTime(at)}`
    : `Added by ${AUTHOR_LABELS[by]}`;
}
