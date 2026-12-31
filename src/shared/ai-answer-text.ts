/**
 * Plain answer prose for brand matching. Citation pills (`[1]`, `[example.com]`)
 * are evidence of a source, not a textual mention, so they are removed. Google
 * often writes a name and then links it again with nothing in between
 * (`Acme[Acme](url)`); the repeat is dropped so the text doesn't read "AcmeAcme".
 */
export function markdownToText(markdown: string) {
  return answerProse(markdown, false).text;
}

// The viewer needs the original Markdown position of each scored character.
// Avoid allocating the index when collecting or scoring answers on the server.
export function markdownSourceOffsets(markdown: string) {
  return answerProse(markdown, true).offsets;
}

function answerProse(markdown: string, trackPositions: boolean) {
  let text = markdown;
  let offsets = trackPositions
    ? Array.from({ length: markdown.length }, (_, i) => i)
    : [];
  function strip(
    pattern: RegExp,
    keep?: (match: RegExpExecArray) => [number, number] | undefined,
  ) {
    let result = "";
    const next: number[] = [];
    function copy(start: number, end: number) {
      result += text.slice(start, end);
      if (trackPositions)
        for (let i = start; i < end; i++) next.push(offsets[i]);
    }
    let from = 0;
    for (const match of text.matchAll(pattern)) {
      copy(from, match.index);
      const retained = keep?.(match);
      if (retained) copy(...retained);
      from = match.index + match[0].length;
    }
    if (!from) return;
    copy(from, text.length);
    text = result;
    offsets = next;
  }

  strip(/!\[[^\]]*\]\([^)\s]*\)/g);
  strip(/\[((?:[^[\]]|\[[^\]]*\])*)\]\((https?:\/\/[^)\s]+)\)/dg, (match) => {
    const [, label, url] = match;
    if (citationPill(label, url) || text.endsWith(label, match.index)) return;
    return match.indices?.[1];
  });
  strip(/\*\*|__|`/g);
  strip(/^#{1,6}\s+/gm);
  strip(/^(\s*)[*+-]\s+/dgm, (match) => match.indices?.[1]);
  return { text, offsets };
}

function citationPill(label: string, url: string): boolean {
  const text = label
    .replace(/^\[|\]$/g, "")
    .trim()
    .toLowerCase();
  if (/^\d+$/.test(text)) return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return text.replace(/^www\./, "") === host.replace(/^www\./, "");
  } catch {
    return false;
  }
}
