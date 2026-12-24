import { createFileRoute } from "@tanstack/react-router";
import { KeywordDiscoveryTool } from "@/components/keyword-discovery-tool";
import { ToolFrame } from "@/lib/free-tools/tool-frame";
import { freeTools } from "@/lib/free-tools/tool-pages";
import { buildPageSeo } from "@/lib/seo";

const TOOL = freeTools["keyword-generator"];

export const Route = createFileRoute("/_marketing/keyword-generator")({
  head: () =>
    buildPageSeo({
      title: "Free Keyword Research Tool & Keyword Generator",
      description:
        "Research any keyword and discover up to 20 related keyword ideas. Compare monthly Google search volume and keyword difficulty by country. No signup, no email.",
      path: TOOL.path,
      titleSuffix: "OpenSEO",
    }),
  component: Page,
});

const HIGHLIGHTS = [
  {
    title: "Your keyword and related ideas",
    description:
      "Start with the phrase you entered, then compare up to 20 ways people search for the same topic.",
  },
  {
    title: "Monthly search volume",
    description:
      "See how often people in your selected country search Google for each phrase.",
  },
  {
    title: "Keyword difficulty",
    description:
      "Compare competition on a scale from 0 to 100. Lower scores suggest a keyword may be easier to rank for.",
  },
];

const SECTIONS = [
  {
    heading: "How to do keyword research",
    body: (
      <ol>
        <li>
          Enter a phrase your customers might search for, such as “invoice
          software”, and choose the country where they live.
        </li>
        <li>
          Compare the first result with more specific phrases in the table. Look
          for an audience you serve, such as freelancers or contractors.
        </li>
        <li>
          Search again with that audience in mind. You can also use the{" "}
          <a href="/competitor-keyword-finder">
            free competitor keyword finder
          </a>{" "}
          to see which phrases bring people to a similar site.
        </li>
      </ol>
    ),
  },
  {
    heading: "How to choose which keywords to target",
    body: (
      <>
        <p>
          In a December 2026 US search, “invoice software” had an estimated
          5,400 monthly searches and a difficulty score of 57. “Invoice software
          for freelancers” had 720 searches and a difficulty score of 16.
        </p>
        <p>
          If your software helps freelancers bill by the hour, start with the
          second phrase. Show how to turn tracked hours into an invoice. That
          gives a freelancer a reason to choose your page.
        </p>
        <p>
          Check which pages Google shows for the phrase. If people are looking
          for a template, give them one they can use. If several phrases bring
          up the same results, cover them on one page. You can compare results
          and save keywords in <a href="/features/keyword-research">OpenSEO</a>.
        </p>
      </>
    ),
  },
];

const FAQS = [
  {
    question: "Where do the keyword ideas come from?",
    answer:
      "The keyword generator uses DataForSEO’s Google keyword database. If you get few ideas for a specific phrase, try a broader topic or a different country.",
  },
  {
    question: "What do missing metrics mean?",
    answer:
      "A dash means the estimate is unavailable. A zero means the provider reported zero. Close variations of a keyword can share the same volume estimate.",
  },
  {
    question: "How current are the results?",
    answer:
      "Search volumes are monthly estimates. We cache each lookup for up to 24 hours.",
  },
  {
    question: "Is this free?",
    answer:
      "Yes. You can check a keyword and get up to 20 related ideas without an account. Usage limits apply. Saving keywords in the full OpenSEO workspace requires an account.",
  },
];

function Page() {
  return (
    <ToolFrame
      tool={TOOL}
      heading="Free Keyword Research Tool"
      wideHeading
      subhead="Check a keyword’s monthly Google search volume and difficulty in your country. The keyword generator also finds up to 20 related ideas."
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
      faqs={FAQS}
      cta={{
        heading: "Choose your next content topic",
        body: "Continue your research in OpenSEO and save keywords to your project. Start with free trial credits.",
        featureLabel: "Explore keyword research",
      }}
    >
      <KeywordDiscoveryTool tool="keyword-generator" />
      <p className="mt-4 text-sm leading-6 text-[var(--color-brand-muted)]">
        Already know a competitor in your space?{" "}
        <a
          className="font-medium text-neutral-950 underline underline-offset-4"
          href="/competitor-keyword-finder"
        >
          Find their ranking keywords &rarr;
        </a>
      </p>
    </ToolFrame>
  );
}
