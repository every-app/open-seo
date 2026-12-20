import { createFileRoute } from "@tanstack/react-router";
import defaultMdxComponents from "fumadocs-ui/mdx";
import { DocsBody } from "fumadocs-ui/page";
import AccuRankerAlternativeContent, {
  frontmatter,
} from "../../../content/marketing/accuranker-alternative.mdx";
import {
  ComparisonTable,
  type ComparisonTableProps,
} from "@/components/comparison-table";
import { buildPageSeo, SITE_URL, toCanonicalUrl } from "@/lib/seo";

const PATH = "/accuranker-alternative";
// AccuRanker prices and limits verified against accuranker.com/pricing/ and accuranker.com/features/accuranker-mcp/ on this
// date. Re-check them whenever you bump it.
const UPDATED = "2026-12-19";

const comparison: ComparisonTableProps = {
  columns: [{ name: "OpenSEO", highlight: true }, { name: "AccuRanker" }],
  rows: [
    {
      label: "Starting price",
      cells: [
        { text: "$10/month, with $10 of usage included", tone: "positive" },
        { text: "Professional: $309/month, or $269/month yearly" },
      ],
    },
    {
      label: "Keywords included",
      cells: [
        {
          text: "Pay per check. 100 keywords weekly is up to $6/month",
          tone: "positive",
        },
        { text: "2,000 on Professional, 10,000 on Expert" },
      ],
    },
    {
      label: "Update frequency",
      cells: [
        {
          text: "Daily, weekly, monthly, or manual, per tracker",
          tone: "positive",
        },
        { text: "Daily on every plan", tone: "positive" },
      ],
    },
    {
      label: "Cost of daily tracking at scale",
      cells: [
        { text: "2,000 keywords daily is up to $900/month", tone: "negative" },
        { text: "2,000 keywords daily is $269/month yearly", tone: "positive" },
      ],
    },
    {
      label: "Users",
      cells: [
        { text: "No per-seat fee", tone: "positive" },
        { text: "Unlimited users on every plan", tone: "positive" },
      ],
    },
    {
      label: "Trial and refunds",
      cells: [
        {
          text: "$0.50 of free trial credits, no card. 30-day money-back guarantee",
          tone: "positive",
        },
        { text: "Demo, and a 14-day refund policy" },
      ],
    },
    {
      label: "Keyword research",
      cells: [
        {
          text: "Volume and CPC in 211 countries. Difficulty and intent in 94 of them",
          tone: "positive",
        },
        { text: "Included, with search intent", tone: "positive" },
      ],
    },
    {
      label: "Backlinks and site audits",
      cells: [
        { text: "Included", tone: "positive" },
        { text: "Not listed in the plans", tone: "negative" },
      ],
    },
    {
      label: "API and data export",
      cells: [
        {
          text: "MCP server and exports to Google Sheets or CSV",
          tone: "positive",
        },
        {
          text: "Read API from Expert. BigQuery on Enterprise",
          tone: "positive",
        },
      ],
    },
    {
      label: "AI agent access (MCP)",
      cells: [
        { text: "Included, starting with the free trial", tone: "positive" },
        { text: "AccuRanker MCP for ChatGPT and Claude", tone: "positive" },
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
      name: "AccuRanker",
      url: "https://www.accuranker.com/",
    },
  ],
};

export const Route = createFileRoute("/_marketing/accuranker-alternative")({
  head: () =>
    buildPageSeo({
      title: "AccuRanker Alternative: Rank Tracking from $10/mo - Open source",
      description:
        "An open source AccuRanker alternative: track Google rankings daily, weekly, or monthly from $10 a month, with keyword research, backlinks, audits, and MCP.",
      path: PATH,
      ogType: "article",
    }),
  component: AccuRankerAlternativePage,
});

function AccuRankerAlternativePage() {
  return (
    <article className="mx-auto max-w-4xl text-neutral-900">
      <header className="mb-10 border-b border-[var(--color-border-subtle)] pb-8">
        <p className="text-sm font-medium text-[var(--color-brand-accent)]">
          AccuRanker alternative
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
        <AccuRankerAlternativeContent
          components={{
            ...defaultMdxComponents,
            ComparisonTable: () => <ComparisonTable {...comparison} />,
            SignUpButton,
          }}
        />
      </DocsBody>

      <section className="mt-14 rounded-xl border border-[var(--color-border-subtle)] bg-white p-6">
        <p className="text-xl font-semibold tracking-tight text-neutral-950">
          Try OpenSEO before your next AccuRanker renewal
        </p>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-brand-muted)]">
          Start with free trial credits, connect Search Console, and set up a
          tracker for the keywords you watch most. If weekly checks cover them,
          you'll pay a fraction of a 2,000-keyword plan.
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
