import { createFileRoute } from "@tanstack/react-router";
import { SpamScoreCheckerTool } from "@/components/spam-score-checker-tool";
import { ToolFrame } from "@/lib/free-tools/tool-frame";
import { freeTools } from "@/lib/free-tools/tool-pages";
import { buildPageSeo } from "@/lib/seo";

const TOOL = freeTools["spam-score-checker"];

export const Route = createFileRoute("/_marketing/spam-score-checker")({
  head: () =>
    buildPageSeo({
      title: "Free Spam Score Checker: Find Spam Backlinks",
      description:
        "Check the spam score of any domain or website and find the spam backlinks pointing at it. A free SEO spam checker with no signup and no email.",
      path: TOOL.path,
      titleSuffix: "OpenSEO",
    }),
  component: SpamScoreCheckerPage,
});

const FAQS = [
  {
    question: "Should I disavow the links you show?",
    answer:
      "Usually not. Google ignores most low-quality links on its own, and disavowing good links does real damage. Treat a high score as a reason to look, not as a to-do list.",
  },
  {
    question: "How many links does the free check show?",
    answer:
      "The 10 highest-spam referring domains, one link each. OpenSEO lets you filter the full backlink profile by spam score and see how much of the profile is affected.",
  },
  {
    question: "Where does the data come from?",
    answer:
      "DataForSEO's backlink index, cached for 24 hours per domain. It's the same data OpenSEO uses for backlink research.",
  },
];

const HIGHLIGHTS = [
  {
    title: "Two spam scores",
    description:
      "One for the links pointing at the domain, one for the domain itself. They answer different questions and often disagree.",
  },
  {
    title: "The worst offenders",
    description:
      "The 10 spammiest referring domains, with the linking page, anchor text, and whether the link is follow or nofollow.",
  },
  {
    title: "Put the score in context",
    description:
      "See spam scores alongside referring domains and domain rank. Use a high score as a reason to review the links, not as proof of a penalty.",
  },
];

const SECTIONS = [
  {
    heading: "What is a spam score in SEO?",
    body: (
      <>
        <p>
          A spam score is a 0 to 100 estimate of how much a website, or the
          links pointing at it, look like spam. Each SEO tool works out its own.
          This checker uses DataForSEO&rsquo;s, which looks for signals its
          index associates with low-quality sites: thin or duplicated content,
          link networks, and unusual outbound link patterns. Higher means more
          of those signals.
        </p>
        <p>
          It is not a Google penalty score. Google publishes no such number, so
          read a spam score as one tool&rsquo;s opinion of a site&rsquo;s links.
        </p>
      </>
    ),
  },
  {
    heading: "How to check for spam backlinks",
    body: (
      <>
        <ol>
          <li>
            Enter the domain above. You get two scores: one for the links
            pointing at the site and one for the site itself.
          </li>
          <li>
            Go down the list of the 10 spammiest referring domains. Spam
            backlinks tend to come from link sellers, casino and pharmacy sites,
            and pages with hundreds of unrelated outbound links, and the anchor
            text often reads like an advert.
          </li>
          <li>
            Open any linking page you are unsure about. If a real site published
            it and a reader would have a reason to click through, the link is
            fine whatever its score.
          </li>
        </ol>
        <p>Most spam backlinks arrive on their own and need no action.</p>
      </>
    ),
  },
  {
    heading: "What is a high spam score?",
    body: (
      <>
        <p>
          OpenSEO draws one line, at 40. A link or referring domain that scores
          40 or higher is marked &ldquo;Likely spam&rdquo; in the backlinks
          table, and one switch hides those links.
        </p>
        <p>
          Below 40 the number doesn&rsquo;t decide it. Judge the link by the
          page it sits on and its anchor text.
        </p>
        <p>
          A whole profile rarely scores zero. A site that has been online for
          years collects directory listings and scraper links, so a backlink
          spam score in the low twenties is normal for a large, long-running
          site.
        </p>
      </>
    ),
  },
];

function SpamScoreCheckerPage() {
  return (
    <ToolFrame
      tool={TOOL}
      heading="Free Backlink Spam Score Checker"
      subhead="Check the spam score of any website. This free SEO tool shows how spammy a domain's backlink profile looks and lists the spam backlinks dragging the score up."
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
      faqs={FAQS}
      cta={{
        heading: "Review more of the backlink profile",
        body: "Filter backlinks by spam score, rank, and follow status in OpenSEO. Start with free trial credits.",
        featureLabel: "Learn about Backlinks",
      }}
    >
      <SpamScoreCheckerTool />
    </ToolFrame>
  );
}
