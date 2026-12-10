import { createFileRoute, Link } from "@tanstack/react-router";
import { headOfSeoAndEducation as role } from "@/lib/careers";
import { buildPageSeo } from "@/lib/seo";

const applicationEmail = "apply@openseo.so";
const applyHref = `mailto:${applicationEmail}?subject=${encodeURIComponent(role.title)}`;

const responsibilities = [
  {
    title: "Run SEO and AEO for OpenSEO",
    description:
      "Own our organic search and AI visibility, from deciding what to work on to shipping changes and measuring results.",
  },
  {
    title: "Run SEO campaigns for customers",
    description:
      "Work directly with a few OpenSEO customers, run campaigns on their behalf, and turn the results into public case studies with their permission.",
  },
  {
    title: "Lead customer education",
    description:
      "Teach people how to do SEO with AI through tutorials, YouTube and short videos, live workshops, docs, talks, and community.",
  },
  {
    title: "Shape the product",
    description:
      "Use OpenSEO in your day-to-day work. Bring what slows you down and what’s missing straight to engineering.",
  },
];

export const Route = createFileRoute(
  "/_marketing/careers/head-of-seo-and-education",
)({
  head: () =>
    buildPageSeo({
      title: role.title,
      description: role.summary,
      path: role.path,
      titleSuffix: "OpenSEO",
    }),
  component: HeadOfSeoAndEducationPage,
});

function HeadOfSeoAndEducationPage() {
  return (
    <article className="mx-auto max-w-3xl">
      <Link
        to="/careers"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-neutral-700 hover:underline"
      >
        <span aria-hidden="true">&larr;</span> All open roles
      </Link>

      <header className="mt-5 border-b border-[var(--color-border-subtle)] pb-8">
        <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-[var(--color-brand-muted)]">
          <span>{role.department}</span>
          <span aria-hidden="true">·</span>
          <span>{role.location}</span>
        </p>
        <h1 className="mt-2 text-4xl font-semibold leading-tight tracking-tight text-neutral-950 md:text-6xl">
          {role.title}
        </h1>
        <p className="mt-5 text-lg leading-8 text-[var(--color-brand-muted)]">
          We’re looking for our first Head of SEO &amp; Education. You’ll run
          hands-on SEO and answer engine optimization (AEO), teach what you
          learn, and help shape the role as we grow.
        </p>
        <a
          href="#apply"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
        >
          How to apply
        </a>
      </header>

      <section className="mt-9">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          About OpenSEO
        </h2>
        <p className="mt-3 leading-7 text-neutral-700">
          OpenSEO is an open-source, pay-as-you-go alternative to Semrush and
          Ahrefs. It covers keyword research, rank tracking, backlinks, site
          audits, and AI visibility. AI agents can use all of it through MCP.
        </p>
      </section>

      <section className="mt-9">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          What you’ll do
        </h2>
        <ul className="mt-3 list-disc space-y-4 pl-5 leading-7 text-neutral-700 marker:text-neutral-400">
          {responsibilities.map(({ title, description }) => (
            <li key={title} className="pl-1">
              <strong className="font-semibold text-neutral-950">
                {title}.
              </strong>{" "}
              {description}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-9">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          What we’re looking for
        </h2>
        <p className="mt-3 leading-7 text-neutral-700">
          You’ve run SEO campaigns yourself and enjoy teaching others how to do
          the work. Experience building and teaching AI-powered SEO and content
          workflows is especially valuable, whether at AirOps or elsewhere.
        </p>
      </section>

      <section
        id="apply"
        className="mt-10 scroll-mt-24 rounded-xl border border-[var(--color-border-subtle)] bg-white p-5 sm:p-6"
      >
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          How to apply
        </h2>
        <p className="mt-3 leading-7 text-neutral-700">
          Send a short introduction, your resume or a link to your profile, and
          one or two examples of campaigns you’ve run or SEO education you’ve
          created. Tell us what you did and what came of it. Warm introductions
          are welcome, too.
        </p>
        <a
          href={applyHref}
          className="mt-4 inline-flex min-h-11 items-center font-medium text-neutral-950 underline decoration-[var(--color-brand-accent)] underline-offset-4 hover:text-neutral-700"
        >
          {applicationEmail}
        </a>
        <p className="text-sm leading-6 text-[var(--color-brand-muted)]">
          We use your application to consider you for this role and contact you
          about it.
        </p>
      </section>
    </article>
  );
}
