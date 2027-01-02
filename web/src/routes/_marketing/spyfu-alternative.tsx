import { createFileRoute } from "@tanstack/react-router";
import defaultMdxComponents from "fumadocs-ui/mdx";
import { DocsBody } from "fumadocs-ui/page";
import SpyFuAlternativeContent, {
  frontmatter,
} from "../../../content/marketing/spyfu-alternative.mdx";
import {
  ComparisonTable,
  type ComparisonTableProps,
} from "@/components/comparison-table";
import { buildPageSeo, SITE_URL, toCanonicalUrl } from "@/lib/seo";

const PATH = "/spyfu-alternative";
// SpyFu prices and limits verified against spyfu.com/mainpurchase/ and developer.spyfu.com on this
// date. Re-check them whenever you bump it.
const UPDATED = "2026-12-19";

const comparison: ComparisonTableProps = {
  columns: [{ name: "OpenSEO", highlight: true }, { name: "SpyFu" }],
  rows: [
    {
      label: "Starting price",
      cells: [
        { text: "$10/month, with $10 of usage included", tone: "positive" },
        { text: "Basic: $59/month, or $528/year" },
      ],
    },
    {
      label: "What the plan includes",
      cells: [
        { text: "Every feature and unlimited projects", tone: "positive" },
        { text: "10,000-row results and 1 tracking project on Basic" },
      ],
    },
    {
      label: "Extra users",
      cells: [
        { text: "No per-seat fee", tone: "positive" },
        { text: "$30/month each on Pro + AI", tone: "negative" },
      ],
    },
    {
      label: "Trial and refunds",
      cells: [
        {
          text: "$0.50 of free trial credits, no card. 30-day money-back guarantee",
          tone: "positive",
        },
        { text: "30-day money-back guarantee", tone: "positive" },
      ],
    },
    {
      label: "Competitor ad research",
      cells: [
        { text: "Not included. CPC for every keyword", tone: "negative" },
        {
          text: "Google Ads history and pre-built campaigns",
          tone: "positive",
        },
      ],
    },
    {
      label: "Keyword research",
      cells: [
        {
          text: "Volume and CPC in 211 countries. Difficulty and intent in 94 of them",
          tone: "positive",
        },
        { text: "Included. Unlimited results from Pro + AI", tone: "positive" },
      ],
    },
    {
      label: "Backlinks",
      cells: [
        {
          text: "DataForSEO's index, with a year of history",
          tone: "positive",
        },
        {
          text: "Included. Unlimited searches from Pro + AI",
          tone: "positive",
        },
      ],
    },
    {
      label: "Tracking projects",
      cells: [
        {
          text: "Unlimited. Rank checks are priced per keyword",
          tone: "positive",
        },
        { text: "1 on Basic, 10 on Pro + AI" },
      ],
    },
    {
      label: "Site audits",
      cells: [
        { text: "Up to 10,000 pages per audit, included", tone: "positive" },
        { text: "50,000 pages a month on Basic", tone: "positive" },
      ],
    },
    {
      label: "AI agent access",
      cells: [
        { text: "MCP server, included from the free trial", tone: "positive" },
        { text: "API on Pro + AI and Team, with included API credits" },
      ],
    },
    {
      label: "White-label reports",
      cells: [
        {
          text: "Your agent builds reports you can share by link",
          tone: "positive",
        },
        { text: "Included from Pro + AI", tone: "positive" },
      ],
    },
    {
      label: "Open source",
      cells: [
        { text: "Yes. MIT license, and you can self-host", tone: "positive" },
        { text: "No", tone: "negative" },
      ],
    },
  ],
};

const webPageLd = {
  "@context": "https://schema.org",
  "@type": "WebPage",
  name: frontmatter.title,
  description: frontmatter.description,
  url: toCanonicalUrl(PATH),
  dateModified: UPDATED,
  about: [
    { "@type": "SoftwareApplication", name: "OpenSEO", url: SITE_URL },
    {
      "@type": "SoftwareApplication",
      name: "SpyFu",
      url: "https://www.spyfu.com/",
    },
  ],
};

export const Route = createFileRoute("/_marketing/spyfu-alternative")({
  head: () =>
    buildPageSeo({
      title: "SpyFu Alternative for SEO from $10/mo - Open source, AI-native",
      description:
        "An open source SpyFu alternative for SEO from $10 a month: competitor keywords, backlinks, rank tracking, and site audits, with no seat fees and an MCP server.",
      path: PATH,
      ogType: "article",
    }),
  component: SpyFuAlternativePage,
});

function SpyFuAlternativePage() {
  return (
    <article className="mx-auto max-w-4xl text-neutral-900">
      <header className="mb-10 border-b border-[var(--color-border-subtle)] pb-8">
        <p className="text-sm font-medium text-[var(--color-brand-accent)]">
          SpyFu alternative
        </p>
        <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight text-neutral-950 md:text-6xl">
          {frontmatter.title}
        </h1>
        {frontmatter.description ? (
          <p className="mt-5 max-w-2xl text-lg leading-8 text-[var(--color-brand-muted)]">
            {frontmatter.description}
          </p>
        ) : null}
        <SignUpButton />
        <p className="mt-3 text-xs text-neutral-500">No credit card needed.</p>
      </header>

      <DocsBody className="min-w-0 text-neutral-800 [&_a:not(.not-prose_a)]:!text-neutral-950 [&_h2]:!text-neutral-950 [&_h2_a]:!no-underline [&_h3]:!text-neutral-950 [&_h3_a]:!no-underline [&_h4]:!text-neutral-950 [&_h4_a]:!no-underline [&_h5_a]:!no-underline [&_h6_a]:!no-underline [&_li]:!text-neutral-700 [&_li_a]:font-medium [&_li_a]:underline [&_li_a]:decoration-[var(--color-brand-accent)] [&_li_a]:underline-offset-4 [&_li_a:hover]:!text-neutral-700 [&_p]:!text-neutral-700 [&_p_a]:font-medium [&_p_a]:underline [&_p_a]:decoration-[var(--color-brand-accent)] [&_p_a]:underline-offset-4 [&_p_a:hover]:!text-neutral-700 [&_strong]:!text-neutral-950">
        <SpyFuAlternativeContent
          components={{
            ...defaultMdxComponents,
            ComparisonTable: () => <ComparisonTable {...comparison} />,
            SignUpButton,
          }}
        />
      </DocsBody>

      <section className="mt-14 rounded-xl border border-[var(--color-border-subtle)] bg-white p-6">
        <p className="text-xl font-semibold tracking-tight text-neutral-950">
          Try OpenSEO before your next SpyFu renewal
        </p>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-brand-muted)]">
          Start with free trial credits, connect Search Console, and run the
          organic research you'd normally do in SpyFu. If it covers what you
          need, you'll pay from $10 a month instead.
        </p>
        <SignUpButton />
      </section>

      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(webPageLd) }}
      />
    </article>
  );
}

function SignUpButton() {
  return (
    <div className="not-prose mt-6">
      <a
        href="https://app.openseo.so/sign-up"
        className="inline-flex h-10 items-center justify-center rounded-lg bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
      >
        Start free trial
        <span className="ml-2" aria-hidden="true">
          &rarr;
        </span>
      </a>
    </div>
  );
}
