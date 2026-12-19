import { createFileRoute } from "@tanstack/react-router";
import { DomainAgeCheckerTool } from "@/components/domain-age-checker-tool";
import { ToolFrame } from "@/lib/free-tools/tool-frame";
import { freeTools } from "@/lib/free-tools/tool-pages";
import { buildPageSeo } from "@/lib/seo";

const TOOL = freeTools["domain-age-checker"];

export const Route = createFileRoute("/_marketing/domain-age-checker")({
  head: () =>
    buildPageSeo({
      title: "Domain Age Checker: Check Website Age for Free",
      description:
        "Free domain age checker tool. See how old a website is: registration date, age, expiry and registrar for up to 10 domain names at once. No signup.",
      path: TOOL.path,
      titleSuffix: "OpenSEO",
    }),
  component: DomainAgeCheckerPage,
});

const FAQS = [
  {
    question: "Where does this data come from?",
    answer:
      "RDAP, the registry protocol that replaced WHOIS. The lookup goes straight to the registry that holds the domain, so there's no third-party data source and nothing to pay for.",
  },
  {
    question: "Why does a domain show no registration data?",
    answer:
      "Some country-code TLDs don't publish RDAP records, and some registries hide dates. The tool says so for that row rather than guessing, and the other domains in your list still return.",
  },
  {
    question: "Is the age the same as when the site launched?",
    answer:
      "No. It's when the domain was first registered. A domain can sit parked for years, or change hands and start over with new content. Check what it ranks for before drawing conclusions.",
  },
];

const HIGHLIGHTS = [
  {
    title: "Age in years and months",
    description:
      "Registration date, age in years and months, last update, and expiry for every domain you paste in.",
  },
  {
    title: "Registrar on record",
    description:
      "Who the domain is registered through, when the registry publishes it.",
  },
  {
    title: "Ten at a time",
    description:
      "Useful when you're sizing up a list of link prospects or expired domains and want the dates in one table.",
  },
];

const SECTIONS = [
  {
    heading: "How to check how old a website is",
    body: (
      <>
        <ol>
          <li>
            Paste the domain names into the box above, one per line. You can
            check up to 10 at once.
          </li>
          <li>
            Read the Registered and Age columns. Registered is the date the
            domain name was first registered, and Age counts from that date in
            years and months.
          </li>
          <li>
            Look at Updated and Expires before you buy a domain or ask a site
            for a link. A name that expires next month may not be there when
            your link goes live.
          </li>
        </ol>
        <p>
          The age is the domain name&rsquo;s, which can be older than the
          website on it. A name can sit parked for years or change owners.
        </p>
      </>
    ),
  },
  {
    heading: "Does domain age matter for SEO?",
    body: (
      <p>
        Barely, on its own. Google has said age isn&rsquo;t a ranking factor.
        What comes with age is everything a site collects over the years: links,
        content, and people searching for it by name. Those do matter. An old,
        empty site ranks worse than a new, useful one, so check what a domain
        ranks for and who links to it before you read anything into its age.
      </p>
    ),
  },
];

function DomainAgeCheckerPage() {
  return (
    <ToolFrame
      tool={TOOL}
      heading="Free Domain Age Checker"
      subhead="Check the age of any domain name or website. See when it was registered, how old it is, when it expires, and which registrar it uses, for up to 10 domains at once, straight from the registry."
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
      faqs={FAQS}
      cta={{
        heading: "Check the domain's rankings and links",
        body: "Look up the domain's ranking keywords and backlinks in OpenSEO. Start with free trial credits.",
        featureLabel: "Learn about Domain Overview",
      }}
    >
      <DomainAgeCheckerTool />
    </ToolFrame>
  );
}
