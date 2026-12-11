import { AppError } from "@/server/lib/errors";
import type { FetchLike } from "./types";

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * One request to a user-supplied analytics host. Redirects are not followed:
 * the base URL was validated, a redirect target was not. The body is parsed
 * as JSON when it is JSON; credentials never reach an error message.
 */
export async function requestJson(
  fetcher: FetchLike,
  url: string,
  init: RequestInit,
): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetcher(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Couldn't reach the analytics server. Check the URL.",
    );
  }
  if (
    response.status >= 500 ||
    (response.status >= 300 && response.status < 400)
  ) {
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      `The analytics server answered with status ${response.status}.`,
    );
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON (a login page, a proxy error): callers go by the status.
  }
  return { status: response.status, body };
}
