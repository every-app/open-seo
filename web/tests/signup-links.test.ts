import { expect, it } from "vitest";
import { signupLink, signupSource } from "../src/lib/signup-links";

it("carries the blog through a tool and pricing without changing checkout or leaking inputs", () => {
  const blog = new URL(
    "https://openseo.so/blogs/seo-tips?utm_source=weekly&utm_medium=sponsored&utm_campaign=dec&utm_content=lead&fbclid=private",
  );
  const entry = signupSource(
    blog,
    "https://news.example.co.uk/private?token=private",
  );
  const tool = new URL("/backlink-checker?target=private.example", blog);
  const href = signupLink(tool, blog, entry)!;
  const destination = new URL(href);
  expect(destination.search).toBe("?target=private.example");
  const carried = new URLSearchParams(destination.hash.slice(1)).get(
    "os_source",
  )!;
  const next = signupSource(destination, blog.href, undefined, carried);
  const pricing = new URL("/pricing", blog);
  const source = signupSource(pricing, blog.href, next);
  const signup = new URL(
    "https://app.openseo.so/sign-up?redirect=%2Fsubscribe%3Fplan%3Dpro",
  );
  const result = new URL(signupLink(signup, pricing, source)!);
  expect(Object.fromEntries(result.searchParams)).toEqual({
    redirect: "/subscribe?plan=pro",
    landing_page: "/blogs/seo-tips",
    last_page: "/pricing",
    referrer_domain: "example.co.uk",
    utm_source: "weekly",
    utm_medium: "sponsored",
    utm_campaign: "dec",
    utm_content: "lead",
  });
  expect(signupSource(destination, "", undefined, carried)).toMatchObject({
    landing_page: "/backlink-checker",
  });
  expect(
    signupSource(destination, "", undefined, carried).utm_source,
  ).toBeUndefined();
});

it("leaves external, private and non-auth app links alone", () => {
  const page = new URL("https://openseo.so/pricing?utm_source=weekly");
  const entry = signupSource(page, "");
  for (const href of [
    "https://external.com/sign-up",
    "https://app.openseo.so/s/private",
    "/seo-report/r/private",
    "/api/event",
  ]) {
    expect(signupLink(new URL(href, page), page, entry)).toBeUndefined();
  }
});
