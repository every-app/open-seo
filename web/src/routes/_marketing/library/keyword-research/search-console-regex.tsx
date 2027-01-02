import { createFileRoute } from "@tanstack/react-router";
import defaultMdxComponents from "fumadocs-ui/mdx";
import Content, {
  frontmatter,
} from "../../../../../content/marketing/library/search-console-regex.mdx";
import { LibrarySpokePage } from "@/components/library-page";
import { buildPageSeo } from "@/lib/seo";

const PATH = "/library/keyword-research/search-console-regex";

const faqs = [
  {
    question: "Does Google Search Console support regex?",
    answer:
      "Yes. The Performance report accepts Custom (regex) filters on queries and page URLs, with Matches regex and Doesn't match regex options. It uses Google's RE2 syntax, matches anywhere in the string unless you anchor it, and ignores case by default.",
  },
  {
    question: "Why does my Search Console regex return nothing?",
    answer:
      "Usually a lookahead, lookbehind or backreference. RE2 does not support them, and through the API the pattern returns zero rows instead of an error. Rewrite negative lookaheads as a Doesn't match regex filter. Also check for an anchor that is too strict, such as ^ on a word that appears mid-query.",
  },
  {
    question: "How long can a Search Console regex be?",
    answer:
      "Up to 4,096 characters. Long brand-variant or URL lists reach the cap first; split them into two filters or shorten them with character classes like jere[mn]y.",
  },
  {
    question: "Can I filter branded queries with regex?",
    answer:
      "Yes, with a pattern that lists your brand and its misspellings, and Search Console also labels queries as branded or non-branded itself. The two disagree on founder names, product names and typos, so compare them before you trust either. Regex only sees named queries; Google's label also counts the hidden ones.",
  },
];

const faqLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: { "@type": "Answer", text: faq.answer },
  })),
};

// DRAFT NOTE (remove before PR): no shipped spoke carries an author. This
// Article block is the least invasive way to credit Jeremy Rivera without
// changing LibrarySpokePage. Drop it if Ben prefers spokes unattributed.
const articleLd = {
  "@context": "https://schema.org",
  "@type": "Article",
  headline: "Google Search Console Regex: 8 Tested Filters and AI Prompts",
  author: { "@type": "Person", name: "Jeremy Rivera" },
  publisher: { "@type": "Organization", name: "OpenSEO" },
  mainEntityOfPage: `https://openseo.so${PATH}`,
};

export const Route = createFileRoute(
  "/_marketing/library/keyword-research/search-console-regex",
)({
  head: () =>
    buildPageSeo({
      title: "Google Search Console Regex: 8 Tested Filters and AI Prompts",
      description: frontmatter.description,
      path: PATH,
      titleSuffix: "OpenSEO Library",
      ogType: "article",
    }),
  component: () => (
    <>
      <LibrarySpokePage
        title={frontmatter.title}
        description={frontmatter.description}
        crumb="Search Console regex filters"
        path={PATH}
      >
        <Content components={{ ...defaultMdxComponents }} />
      </LibrarySpokePage>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }}
      />
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleLd) }}
      />
    </>
  ),
});
