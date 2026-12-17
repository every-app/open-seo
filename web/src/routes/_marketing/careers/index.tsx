import { createFileRoute, Link } from "@tanstack/react-router";
import { openRoles } from "@/lib/careers";
import { buildPageSeo } from "@/lib/seo";

export const Route = createFileRoute("/_marketing/careers/")({
  head: () =>
    buildPageSeo({
      title: "Careers",
      description: "Explore open roles at OpenSEO.",
      path: "/careers",
      titleSuffix: "OpenSEO",
      noIndex: true,
    }),
  component: CareersPage,
});

function CareersPage() {
  return (
    <article className="mx-auto max-w-3xl">
      <header>
        <h1 className="text-4xl font-semibold leading-tight tracking-tight text-neutral-950 md:text-6xl">
          Careers at OpenSEO
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-8 text-[var(--color-brand-muted)]">
          Help us build open-source SEO tools and teach people how to put them
          to work.
        </p>
      </header>

      <section aria-labelledby="open-roles" className="mt-12">
        <h2
          id="open-roles"
          className="text-2xl font-semibold tracking-tight text-neutral-950"
        >
          Open roles
        </h2>
        <ul className="mt-4 space-y-3">
          {openRoles.map((role) => (
            <li key={role.path}>
              <Link
                to={role.path}
                className="flex items-center justify-between gap-4 rounded-xl border border-[var(--color-border-subtle)] bg-white p-5 transition-colors hover:border-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neutral-950 sm:p-6"
              >
                <div>
                  <p className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--color-brand-muted)]">
                    <span>{role.department}</span>
                    <span aria-hidden="true">·</span>
                    <span>{role.location}</span>
                  </p>
                  <h3 className="mt-1 text-xl font-semibold tracking-tight text-neutral-950">
                    {role.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--color-brand-muted)]">
                    {role.summary}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="shrink-0 text-xl text-neutral-950"
                >
                  &rarr;
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
