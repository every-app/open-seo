import { createFileRoute } from "@tanstack/react-router";
import { DaPaCheckerTool } from "@/components/da-pa-checker-tool";
import { ToolFrame } from "@/lib/free-tools/tool-frame";
import { freeTools } from "@/lib/free-tools/tool-pages";
import { buildPageSeo } from "@/lib/seo";

const TOOL = freeTools["da-pa-checker"];

export const Route = createFileRoute("/_marketing/da-pa-checker")({
  head: () =>
    buildPageSeo({
      title: "Free DA PA Checker | Domain Rank and Page Rank",
      description:
        "Check the backlink strength of a domain and a specific page on a 0–100 scale. No signup.",
      path: TOOL.path,
      titleSuffix: "OpenSEO",
    }),
  component: DaPaCheckerPage,
});

const HIGHLIGHTS = [
  {
    title: "Domain Rank",
    description:
      "See the strength of the site’s backlink profile across its pages.",
  },
  {
    title: "Page Rank",
    description:
      "Check the strength of the links to one URL. A new article can score low even on a well-known site.",
  },
  {
    title: "The exact addresses checked",
    description: "Even a trailing slash can change the page score.",
  },
];

const SECTIONS = [
  {
    heading: "Which score matters when you’re looking for a backlink?",
    body: (
      <>
        <p>Check the Page Rank of the URL where your link would appear.</p>
        <p>
          When we checked openseo.so, its Domain Rank was 45. The homepage
          scored 44 and the pricing page scored 26. For a link on the pricing
          page, compare 26 with the Page Rank of your other options.
        </p>
        <p>
          Before you pitch, read the page. Would someone following the link find
          what they need? Then use the{" "}
          <a href="/backlink-checker">Backlink Checker</a> to see which sites
          already link to the domain.
        </p>
      </>
    ),
  },
];

const FAQS = [
  {
    question: "Are these the same as Moz DA and PA?",
    answer:
      "No. Moz calculates Domain Authority (DA) and Page Authority (PA) from its own link index. This checker uses DataForSEO’s Domain Rank and Page Rank.",
  },
  {
    question: "What’s a good domain or page rank?",
    answer:
      "Use similar sites or pages that rank for your target keyword as a benchmark.",
  },
  {
    question: "Does a Page Rank of 0 mean there’s no data?",
    answer:
      "No. Zero is the lowest Page Rank. Missing scores appear as “No data.” Check the final URL after redirects, including www and any trailing slash.",
  },
  {
    question: "Which addresses does the checker send to DataForSEO?",
    answer:
      "We send the domain and page URL, including any query parameters. If you enter just a domain or subdomain, such as blog.example.com, we use its HTTPS homepage. If www is a subdomain, we keep it only in the page URL.",
  },
];

function DaPaCheckerPage() {
  return (
    <ToolFrame
      tool={TOOL}
      heading="DA PA Checker"
      subhead="Check Domain Rank and Page Rank, two measures of backlink strength on a 0–100 scale."
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
      faqs={FAQS}
      cta={{
        heading: "See which pages attract links",
        body: "Review each page’s referring domains and anchor text.",
        featureLabel: "Explore Backlinks",
      }}
    >
      <DaPaCheckerTool />
    </ToolFrame>
  );
}
