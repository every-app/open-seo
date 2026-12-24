import { describe, expect, it } from "vitest";
import { normalizeMozBacklinksTarget } from "@/server/lib/moz/siteQuery";
import { MOZ_SUBFOLDER_UNSUPPORTED_MESSAGE } from "@/shared/dataProviders";

describe("normalizeMozBacklinksTarget", () => {
  it.each([
    {
      name: "subdomains is Moz's root domain, www stripped",
      input: "www.example.com",
      options: { scope: "subdomains" as const },
      expected: {
        siteQuery: { query: "example.com", scope: "domain" },
        scope: "subdomains",
        displayTarget: "example.com",
        level: "root_domain",
      },
    },
    {
      name: "domain is the hostname as entered as a Moz subdomain",
      input: "www.example.com",
      options: { scope: "domain" as const },
      expected: {
        siteQuery: { query: "www.example.com", scope: "subdomain" },
        scope: "domain",
        displayTarget: "www.example.com",
        level: "subdomain",
      },
    },
    {
      name: "a path with no scope is the exact page, not a subfolder",
      input: "example.com/blog",
      options: {},
      expected: {
        siteQuery: { query: "https://example.com/blog", scope: "url" },
        scope: "exact_url",
        displayTarget: "https://example.com/blog",
        level: "page",
      },
    },
  ])("$name", ({ input, options, expected }) => {
    expect(normalizeMozBacklinksTarget(input, options)).toEqual(expected);
  });

  it("ignores a terminal DNS dot for host scopes and preserves exact URLs", () => {
    expect(
      normalizeMozBacklinksTarget("example.com.", { scope: "subdomains" })
        .siteQuery,
    ).toEqual({
      query: "example.com",
      scope: "domain",
    });
    expect(
      normalizeMozBacklinksTarget("www.example.com.", { scope: "domain" })
        .displayTarget,
    ).toBe("www.example.com");
    expect(
      normalizeMozBacklinksTarget("https://example.com./blog", {
        scope: "exact_url",
      }).siteQuery.query,
    ).toBe("https://example.com./blog");
  });

  it("rejects other protocols before making a paid query", () => {
    expect(() =>
      normalizeMozBacklinksTarget("ftp://example.com/docs/"),
    ).toThrow("Enter an HTTP or HTTPS URL.");
  });

  it("keeps a nested host at hostname scope and preserves the exact page path", () => {
    expect(normalizeMozBacklinksTarget("blog.example.com").siteQuery).toEqual({
      query: "blog.example.com",
      scope: "subdomain",
    });
    expect(
      normalizeMozBacklinksTarget("https://example.org/docs/").siteQuery.query,
    ).toBe("https://example.org/docs/");
  });

  it("rejects the subfolder scope with the provider-switch hint", () => {
    expect(() =>
      normalizeMozBacklinksTarget("example.com/blog", { scope: "subfolder" }),
    ).toThrow(
      expect.objectContaining({
        code: "VALIDATION_ERROR",
        message: MOZ_SUBFOLDER_UNSUPPORTED_MESSAGE,
      }),
    );
  });

  it("rejects a page URL with a query string instead of dropping it", () => {
    expect(() =>
      normalizeMozBacklinksTarget("example.com/blog?page=2", {
        scope: "exact_url",
      }),
    ).toThrow(
      expect.objectContaining({
        code: "VALIDATION_ERROR",
        message: "Page URLs with query strings or fragments are not supported",
      }),
    );
  });
});
