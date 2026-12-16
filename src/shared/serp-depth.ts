/**
 * The most Google results one search can return. Google asks for a sign-in
 * from page 4 on since 2026-12-16, and our providers only read signed-out
 * pages, so a deeper search gets page 3 at most. Trackers saved with a deeper
 * setting are capped when read, not rewritten.
 */
export const MAX_SERP_DEPTH = 30;
