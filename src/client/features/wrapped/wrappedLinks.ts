/** The link a shared slide carries: it opens the visitor's own deck. */
export const WRAPPED_LINK = "/wrapped";

/** SEO Wrapped's pages: the shared link and a project's deck. */
export function isWrappedPath(pathname: string) {
  return pathname === WRAPPED_LINK || /^\/p\/[^/]+\/wrapped$/.test(pathname);
}
