import { createFileRoute } from "@tanstack/react-router";
import { WebsiteTrafficCheckerTool } from "@/components/website-traffic-checker-tool";
import { ToolFrame } from "@/lib/free-tools/tool-frame";
import { freeTools } from "@/lib/free-tools/tool-pages";
import { buildPageSeo } from "@/lib/seo";

const TOOL = freeTools["website-traffic-checker"];

export const Route = createFileRoute("/_marketing/website-traffic-checker")({
  head: () =>
    buildPageSeo({
      title: "Free Website Traffic Checker for Organic Search",
      description:
        "Estimate monthly visits from Google Search for any website. Compare two domains in one country and see their top organic keywords and pages. No signup.",
      path: TOOL.path,
      titleSuffix: "OpenSEO",
    }),
  component: WebsiteTrafficCheckerPage,
});

const FAQS = [
  {
    question: "Can I check a competitor's website traffic for free?",
    answer:
      "Yes. You don’t need access to the site. Each report shows up to five keywords and five pages per domain, ordered by estimated traffic.",
  },
  {
    question: "How accurate is the traffic estimate?",
    answer:
      "DataForSEO estimates how many clicks a ranking earns from its position and the number of searches for that keyword. Similar searches can share a volume estimate, so adding them up can overstate traffic. For your own site, check clicks in Google Search Console.",
  },
  {
    question: "Does this include all visits to a website?",
    answer:
      "No. The estimate excludes ads, social media, referrals and direct visits.",
  },
  {
    question: "What does traffic value mean?",
    answer:
      "Traffic value estimates what you'd pay each month to buy the same clicks through Google Ads. A site can have fewer visits and a higher traffic value if advertisers pay more for its keywords.",
  },
  {
    question: "Why are there no ranking keywords for a site?",
    answer:
      "DataForSEO may have no rankings for that domain in the selected country. Check the spelling and try the country where the site does most of its business.",
  },
  {
    question: "How often do the results change?",
    answer: "We cache results for each domain and country for up to 24 hours.",
  },
];

const HIGHLIGHTS = [
  {
    title: "Monthly organic traffic",
    description:
      "Estimated visits from unpaid Google results in the country you choose.",
  },
  {
    title: "Top keywords and pages",
    description:
      "See search volume, position and ranking URL for each top keyword, plus estimated visits for each top page.",
  },
  {
    title: "Compare two domains",
    description:
      "See monthly visits, traffic value, keyword counts and ranking pages side by side.",
  },
];

const SECTIONS = [
  {
    heading: "How to check website traffic for free",
    body: (
      <ol>
        <li>
          Enter a competitor’s domain, such as servpro.com, and choose the
          country where you compete.
        </li>
        <li>Look for a URL that appears under more than one top keyword.</li>
        <li>
          If that URL also appears in the top pages table, check the{" "}
          <strong>Traffic</strong> column for its estimated monthly visits.
        </li>
      </ol>
    ),
  },
  {
    heading: "How to compare your traffic with a competitor’s",
    body: (
      <>
        <p>
          When we{" "}
          <a href="/library/competitive-analysis/competitor-traffic-estimates">
            checked servpro.com
          </a>
          , we saw an estimated 3,023,467 organic visits a month. The top search
          was about carpet cleaning. If you only repair water damage, look
          further down the list.
        </p>
        <p>
          Two of the top five searches were &ldquo;water damage restoration near
          me&rdquo; and &ldquo;water restoration services.&rdquo; Both led to
          the same page, <strong>/services/water-damage</strong>. Compare that
          page with yours before you write a separate page for each term.
        </p>
        <p>
          If the top five searches cover services you don&rsquo;t offer, use the{" "}
          <a href="/competitor-keyword-finder">competitor keyword finder</a> to
          see up to 20 keywords and the pages that rank for them.
        </p>
      </>
    ),
  },
];

function WebsiteTrafficCheckerPage() {
  return (
    <ToolFrame
      tool={TOOL}
      heading="Free Website Traffic Checker"
      wideHeading
      subhead="Estimate monthly visits from Google’s organic search results and see which keywords and pages bring them in."
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
      faqs={FAQS}
      cta={{
        heading: "Explore more keywords and pages",
        body: "Explore domain reports, save promising keywords, and track their rankings in OpenSEO. Start with free trial credits.",
        featureLabel: "Learn about Domain Overview",
      }}
    >
      <WebsiteTrafficCheckerTool />
    </ToolFrame>
  );
}
