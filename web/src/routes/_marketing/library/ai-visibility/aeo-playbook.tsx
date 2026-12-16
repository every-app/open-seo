import { createFileRoute } from "@tanstack/react-router";
import defaultMdxComponents from "fumadocs-ui/mdx";
import Content, {
  frontmatter,
} from "../../../../../content/marketing/library/aeo-playbook.mdx";
import { LibrarySpokePage } from "@/components/library-page";
import { SendToAgent } from "@/components/send-to-agent";
import { buildPageSeo } from "@/lib/seo";
import { AI_VISIBILITY_LIBRARY } from "@/lib/strategy-libraries";

const PATH = "/library/ai-visibility/aeo-playbook";

const faqs = [
  {
    question: "What is AEO?",
    answer:
      "Answer engine optimization: the work of getting your brand named, cited and recommended in answers from AI assistants such as ChatGPT, Claude, Gemini, Perplexity and Google's AI Overviews and AI Mode. GEO (generative engine optimization) usually means the same thing.",
  },
  {
    question: "How is AEO different from SEO?",
    answer:
      "SEO gets a page ranked in a list of links. AEO gets a brand chosen inside an answer. They overlap, because engines that search before answering pick from pages that rank, but the AI answer leans heavily on third-party pages, community threads and how consistently the web describes you.",
  },
  {
    question: "How many questions should I track?",
    answer:
      "Enough to see patterns, not one-off answers. Twelve to fifteen questions across two or three topics is a workable start. With fewer than about ten, treat the results as directions to check, not conclusions.",
  },
  {
    question: "How long does it take to show up in AI answers?",
    answer:
      "Answers that search the web can change as soon as the pages they cite change, so getting onto a cited list or fixing a page can show within weeks. Answers from what the model already knows move slowly, as the wider web's description of you changes.",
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

export const Route = createFileRoute(
  "/_marketing/library/ai-visibility/aeo-playbook",
)({
  head: () =>
    buildPageSeo({
      title: "The AEO Playbook: How to Get Recommended by AI",
      description: frontmatter.description,
      path: PATH,
      titleSuffix: "OpenSEO Library",
      ogType: "article",
    }),
  component: () => (
    <LibrarySpokePage
      title={frontmatter.title}
      description={frontmatter.description}
      crumb="The AEO playbook"
      path={PATH}
      library={AI_VISIBILITY_LIBRARY}
    >
      <Content components={{ ...defaultMdxComponents, SendToAgent }} />
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }}
      />
    </LibrarySpokePage>
  ),
});
