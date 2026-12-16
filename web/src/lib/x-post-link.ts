const X_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
]);

// The author's handle or i/web, then the post's status ID.
const POST_PATH = /^\/(?:i\/web|[A-Za-z0-9_]{1,15})\/status\/(\d+)\/?$/;

/**
 * The status ID of the X post linked in the pasted text, which may carry
 * words around the link, as X's "Copy link" text sometimes does.
 */
export function postIdFromLink(text: string): string | null {
  const candidate = /(?:https?:\/\/)?\S*(?:x|twitter)\.com\/\S*/i.exec(text);
  if (!candidate) return null;
  let url: URL;
  try {
    const link = candidate[0];
    url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !X_HOSTS.has(url.hostname)) return null;
  return POST_PATH.exec(url.pathname)?.[1] ?? null;
}
