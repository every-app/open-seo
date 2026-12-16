import { createFileRoute } from "@tanstack/react-router";
import { buildBreadcrumbJsonLd, buildPageSeo } from "@/lib/seo";
import { aiVisibilityStrategies } from "@/lib/strategy-libraries";

const PATH = "/library/ai-visibility";

const breadcrumbLd = buildBreadcrumbJsonLd([
  { name: "Strategy Library", path: "/library" },
  { name: "AI Visibility", path: PATH },
]);

const linkClass =
  "font-medium text-neutral-950 underline decoration-[var(--color-brand-accent)] underline-offset-4";

export const Route = createFileRoute("/_marketing/library/ai-visibility/")({
  head: () =>
    buildPageSeo({
      title: "AI Visibility and AEO: The Strategy Library",
      description:
        "Strategies for getting your brand named, cited and recommended by ChatGPT, Claude, Gemini, Perplexity and Google's AI answers, each with a workflow and an OpenSEO MCP prompt.",
      path: PATH,
      titleSuffix: "OpenSEO",
    }),
  component: AiVisibilityLibraryPage,
});

function AiVisibilityLibraryPage() {
  return (
    <article className="mx-auto max-w-5xl">
      <header className="max-w-3xl">
        <nav
          aria-label="Breadcrumb"
          className="text-sm text-[var(--color-brand-muted)]"
        >
          <a
            href="/library"
            className="font-medium text-[var(--color-brand-accent)]"
          >
            Strategy Library
          </a>{" "}
          / <span>AI Visibility</span>
        </nav>
        <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight text-neutral-950 md:text-6xl">
          The AI Visibility Strategy Library
        </h1>
        <p className="mt-5 text-lg leading-8 text-[var(--color-brand-muted)]">
          How to get your brand named, cited and recommended when buyers ask AI
          what to choose. Each strategy includes a workflow and a copy-paste
          OpenSEO MCP prompt.
        </p>
      </header>

      <section className="mt-12">
        <div className="grid gap-4 md:grid-cols-2">
          {aiVisibilityStrategies.map((strategy, index) => {
            const number = String(index + 1).padStart(2, "0");
            return (
              <a
                key={strategy.href}
                href={strategy.href}
                className="rounded-lg border border-[var(--color-border-subtle)] bg-white p-5 transition-colors hover:border-neutral-900"
              >
                <span className="font-mono text-sm tabular-nums text-[var(--color-brand-accent)]">
                  {number}
                </span>
                <h2 className="mt-3 text-base font-semibold text-neutral-950">
                  {strategy.title}
                  <span
                    aria-hidden="true"
                    className="ml-1 text-[var(--color-brand-accent)]"
                  >
                    &rarr;
                  </span>
                </h2>
                <p className="mt-2 text-sm leading-6 text-[var(--color-brand-muted)]">
                  {strategy.description}
                </p>
              </a>
            );
          })}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          What OpenSEO tracks
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-neutral-700">
          OpenSEO asks your buyers&rsquo; questions on ChatGPT, Claude, Gemini,
          Perplexity, Google AI Overviews and Google AI Mode, and records which
          brands each answer names and which pages it cites. Prompt Research
          finds the questions, Prompt Explorer shows one answer and the searches
          behind it, and Prompt Tracking asks your saved questions daily, weekly
          or monthly, with your share of voice next to each competitor&rsquo;s.
          See{" "}
          <a href="/features/ai-brand-visibility" className={linkClass}>
            AI brand visibility
          </a>{" "}
          for the app, or run it from your assistant through the{" "}
          <a href="/docs/mcp" className={linkClass}>
            OpenSEO MCP
          </a>{" "}
          and the{" "}
          <a href="/docs/skills/ai-visibility-audit" className={linkClass}>
            AI visibility audit
          </a>{" "}
          skill.
        </p>
      </section>

      <section className="mt-12 flex flex-col items-start justify-between gap-4 rounded-xl border border-[var(--color-border-subtle)] bg-white p-6 sm:flex-row sm:items-center md:p-8">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
            Check what AI says about you
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--color-brand-muted)]">
            OpenSEO is open source. Self-host it, or use the hosted app for
            $10/month.
          </p>
        </div>
        <a
          href="https://app.openseo.so/sign-up"
          className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
        >
          Start with OpenSEO
          <span aria-hidden="true" className="ml-2">
            &rarr;
          </span>
        </a>
      </section>

      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }}
      />
    </article>
  );
}
