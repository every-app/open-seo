import { cn } from "cn";
import wordmarkBlackUrl from "@/client/assets/openseo-wordmark-black.png";
import wordmarkWhiteUrl from "@/client/assets/openseo-wordmark-white.png";

export const WORDMARK_SRC = {
  black: wordmarkBlackUrl,
  white: wordmarkWhiteUrl,
} as const;

const WORDMARK_WIDTH = 888;
const WORDMARK_HEIGHT = 166;

/**
 * `<link rel="preload">` entries for routes that display the wordmark. Put in a
 * route's `head()` so both shades download while the HTML parses — before the
 * client-only app shell mounts.
 */
export const wordmarkPreloadLinks = [
  {
    rel: "preload",
    as: "image",
    href: wordmarkBlackUrl,
    fetchPriority: "high" as const,
  },
  {
    rel: "preload",
    as: "image",
    href: wordmarkWhiteUrl,
    fetchPriority: "high" as const,
  },
];

/**
 * The OpenSEO wordmark in both shades, switched in CSS by `data-theme`.
 * Rendering both keeps the other shade loaded so switching themes never flashes
 * the wrong one, and matches both preload links above.
 */
export function Wordmark({
  className,
  alt = "OpenSEO",
}: {
  className?: string;
  alt?: string;
}) {
  return (
    <span className={cn("o-wordmark", className)}>
      <img
        src={wordmarkBlackUrl}
        alt={alt}
        width={WORDMARK_WIDTH}
        height={WORDMARK_HEIGHT}
        decoding="sync"
        fetchPriority="high"
        className="o-wordmark-light"
      />
      <img
        src={wordmarkWhiteUrl}
        alt={alt}
        width={WORDMARK_WIDTH}
        height={WORDMARK_HEIGHT}
        decoding="sync"
        fetchPriority="high"
        className="o-wordmark-dark"
      />
    </span>
  );
}
