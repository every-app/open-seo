import { describe, expect, it } from "vitest";
import type { MozLinkRow } from "@/server/features/backlinks/services/mozBacklinksSchema";
import { onePerSite } from "./mozLinkRows";

function link(sourceUrl: string): MozLinkRow {
  return {
    sourceUrl,
    sourceDomain: "",
    sourcePageAuthority: null,
    sourceDomainAuthority: null,
    sourceSpamScore: null,
    targetUrl: "https://example.com/",
    anchorText: null,
    firstSeen: null,
    lastSeen: null,
    lostAt: null,
    nofollow: false,
    redirect: false,
  };
}

describe("onePerSite", () => {
  it("keeps each linking host's first link in order and counts the rest", () => {
    const rows = onePerSite([
      link("https://www.sfgate.com/a"),
      link("https://medium.com/b"),
      link("https://sfgate.com/c"),
      link("https://writer.medium.com/d"),
      link("https://www.sfgate.com/e"),
    ]);
    expect(
      rows.map((row) => [
        row.sourceUrl,
        row.otherLinks?.map((other) => other.sourceUrl),
      ]),
    ).toEqual([
      [
        "https://www.sfgate.com/a",
        ["https://sfgate.com/c", "https://www.sfgate.com/e"],
      ],
      ["https://medium.com/b", []],
      ["https://writer.medium.com/d", []],
    ]);
  });
});
