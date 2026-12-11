import { createFileRoute } from "@tanstack/react-router";
import { BacklinkCheckerTool } from "@/components/backlink-checker-tool";
import { ToolFrame } from "@/lib/free-tools/tool-frame";
import { freeTools } from "@/lib/free-tools/tool-pages";
import { buildPageSeo } from "@/lib/seo";

const TOOL = freeTools["backlink-checker"];

export const Route = createFileRoute("/_marketing/backlink-checker")({
  // `?target=example.com` prefills the input. Plain links still work.
  validateSearch: (search: Record<string, unknown>): { target?: string } =>
    typeof search.target === "string" ? { target: search.target } : {},
  head: () =>
    buildPageSeo({
      title: "Free Backlink Checker: Find Any Site's Backlinks",
      description:
        "Free SEO backlink checker tool. Find the backlinks of any site or competitor: referring domains, anchor text and follow status. No signup, no email.",
      path: TOOL.path,
      titleSuffix: "OpenSEO",
    }),
  component: BacklinkCheckerPage,
});

const FAQS = [
  {
    question: "Where does the backlink data come from?",
    answer:
      "Results come from DataForSEO's link index, the same data source that powers backlink research inside OpenSEO. The index is refreshed continuously, so counts can differ slightly from other tools that crawl the web on their own schedule.",
  },
  {
    question: "How many backlinks can I see for free?",
    answer:
      "The free checker shows a domain's summary metrics and its top 15 backlinks, one per referring domain, ranked by domain strength. Sign up for OpenSEO to page through the full list, see referring domains and anchors, filter out spam, and export the data.",
  },
  {
    question: "Can I check a competitor's backlinks?",
    answer:
      "Yes. Enter your domain, a competitor's, or a site you're evaluating for outreach. Backlink data is public-web data, so no site ownership or verification is needed.",
  },
  {
    question: "What is domain rank?",
    answer:
      "Domain rank is a 0-100 score of a domain's link-profile strength, similar to domain authority metrics in other tools. Higher means the domain has more and stronger links pointing at it.",
  },
  {
    question: "Can I track new and lost backlinks?",
    answer:
      "Not with the free checker, which shows the profile as it is today. The Backlinks feature in OpenSEO charts a domain's backlinks and referring domains for the last 12 months, with new and lost links for each month.",
  },
  {
    question: "How is this different from the links report in Search Console?",
    answer:
      "Search Console's Links report only covers sites you have verified. It shows a sample of your links, with each table limited to 1,000 rows, and no rank or spam score. This checker works on any domain, so you can look at a competitor, and it adds domain rank and follow status to each link.",
  },
];

const HIGHLIGHTS = [
  {
    title: "Link profile summary",
    description:
      "Domain rank, total backlinks, referring domains, and broken backlinks for the domain you check.",
  },
  {
    title: "Top backlinks",
    description:
      "The strongest links pointing at the domain, one per referring domain, with anchor text and follow status.",
  },
  {
    title: "Competitor visibility",
    description:
      "Works on any domain, so you can see who links to competitors and where their authority comes from.",
  },
];

const SECTIONS = [
  {
    heading: "How to find the backlinks of a website",
    body: (
      <>
        <ol>
          <li>
            Type the site&rsquo;s domain into the box above, such as
            example.com. It can be your site, a competitor&rsquo;s, or one you
            are thinking of asking for a link.
          </li>
          <li>
            Read the four numbers first. Referring domains is how many separate
            websites link to the site. Backlinks counts every link, so one
            website that links from 500 pages adds 500 to it.
          </li>
          <li>
            Go down the table. Each row is the strongest link from one referring
            domain, with the page it sits on, its anchor text, and whether it is
            followed.
          </li>
        </ol>
        <p>
          The free check stops at the top 15 links. OpenSEO lists the rest, with
          filters and export.
        </p>
      </>
    ),
  },
  {
    heading: "How to check the quality of a backlink",
    body: (
      <>
        <p>A long list of links says little. Check four things on each one:</p>
        <ul>
          <li>
            <strong>Domain rank.</strong> The 0-100 strength of the site the
            link comes from. A link from a site at 60 usually counts for more
            than one from a site at 5.
          </li>
          <li>
            <strong>Relevance.</strong> Open the linking page. If it covers the
            same subject as the page it links to, a reader has a reason to
            click, and that is the kind of link worth having.
          </li>
          <li>
            <strong>Follow status.</strong> A followed link can pass ranking
            credit. A nofollow link asks search engines not to count it.
          </li>
          <li>
            <strong>Spam score.</strong> How much the linking site looks like a
            link seller or a scraper. Run the domain through the{" "}
            <a href="/spam-score-checker">free spam score checker</a> to see its
            score and the worst links pointing at it.
          </li>
        </ul>
      </>
    ),
  },
];

function BacklinkCheckerPage() {
  const { target } = Route.useSearch();

  return (
    <ToolFrame
      tool={TOOL}
      heading="Free Backlink Checker"
      subhead="Find the backlinks of any site, yours or a competitor's. Enter a domain into this free SEO tool to see its domain rank, referring domains, and top backlinks with anchor text and follow status."
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
      faqs={FAQS}
      cta={{
        heading: "Explore more backlinks",
        body: "Browse referring domains, review anchor text, and filter backlinks in OpenSEO. Start with free trial credits.",
        featureLabel: "Learn about the Backlinks feature",
      }}
    >
      <BacklinkCheckerTool initialTarget={target} />
    </ToolFrame>
  );
}
