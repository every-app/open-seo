import { getDomain } from "tldts";
import {
  campaignSchema,
  signupSourceSchema,
  type SignupSource,
} from "../../../src/shared/signup-source";

export function signupSource(
  page: URL,
  referrer: string,
  previous?: SignupSource,
  carried?: string,
) {
  const campaign = campaignSchema.parse(Object.fromEntries(page.searchParams));
  const from =
    referrer.startsWith("https://") || referrer.startsWith("http://")
      ? new URL(referrer)
      : null;
  if (!Object.values(campaign).some(Boolean)) {
    if (previous) return previous;
    if (carried && from?.origin === page.origin) {
      const source = signupSourceSchema.parse(
        Object.fromEntries(new URLSearchParams(carried)),
      );
      if (source.landing_page) return source;
    }
  }
  const domain =
    from && from.origin !== page.origin ? getDomain(from.hostname) : null;
  return signupSourceSchema.parse({
    ...campaign,
    landing_page: page.pathname,
    referrer_domain: domain === "openseo.so" ? null : domain,
  });
}

export function signupLink(url: URL, page: URL, source: SignupSource) {
  if (
    !source.landing_page ||
    !signupSourceSchema.shape.last_page.parse(page.pathname)
  )
    return;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(source)) {
    if (value) params.set(key, value);
  }
  if (
    url.origin === "https://app.openseo.so" &&
    ["/sign-up", "/sign-in"].includes(url.pathname)
  ) {
    // Preserve checkout, auth method and any explicitly tagged signup link.
    const tagged = Object.values(
      campaignSchema.parse(Object.fromEntries(url.searchParams)),
    ).some(Boolean);
    for (const [key, value] of params) {
      if (!tagged || !key.startsWith("utm_")) url.searchParams.set(key, value);
    }
    url.searchParams.set("last_page", page.pathname);
  } else if (
    url.origin === page.origin &&
    url.pathname !== page.pathname &&
    signupSourceSchema.shape.landing_page.parse(url.pathname)
  ) {
    // Fragments never reach the HTTP request or its Referer header. The root
    // document restores the original anchor before loading the router.
    const fragment = new URLSearchParams({ os_source: params.toString() });
    if (url.hash) fragment.set("anchor", url.hash);
    url.hash = fragment.toString();
  } else return;
  return url.href;
}
