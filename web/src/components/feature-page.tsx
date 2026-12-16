import type { FeaturePage } from "@/lib/feature-pages";
import { buildBreadcrumbJsonLd, SITE_URL, toCanonicalUrl } from "@/lib/seo";

type FeaturePageProps = {
  page: FeaturePage;
};

export function FeaturePageTemplate({ page }: FeaturePageProps) {
  return (
    <article className="mx-auto max-w-5xl">
      <header className="max-w-3xl">
        <p className="text-sm font-medium text-[var(--color-brand-accent)]">
          {page.eyebrow}
        </p>
        <h1 className="mt-3 text-4xl font-semibold leading-tight tracking-tight text-neutral-950 md:text-6xl">
          {page.title}
        </h1>
        <p className="mt-5 text-lg leading-8 text-[var(--color-brand-muted)]">
          {page.description}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <a
            href="https://app.openseo.so/sign-up"
            className="inline-flex h-11 items-center justify-center rounded-lg bg-neutral-950 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
          >
            Try OpenSEO
            <span aria-hidden="true" className="ml-2">
              &rarr;
            </span>
          </a>
          {page.secondaryCta ? (
            <a
              href={page.secondaryCta.href}
              className="inline-flex h-11 items-center justify-center rounded-lg border border-[var(--color-border-subtle)] bg-white px-5 text-sm font-medium text-neutral-950 transition-colors hover:border-neutral-900"
            >
              {page.secondaryCta.label}
              <span
                aria-hidden="true"
                className="ml-2 text-[var(--color-brand-accent)]"
              >
                &rarr;
              </span>
            </a>
          ) : null}
        </div>
      </header>

      <FeatureImage page={page} />

      {page.toolCallout ? (
        <ToolCallout callout={page.toolCallout} />
      ) : page.featuredLink ? (
        <section className="mt-12">
          <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
            <a
              href={page.featuredLink.href}
              className="underline decoration-[var(--color-brand-accent)] underline-offset-4"
            >
              {page.featuredLink.title}
            </a>
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-brand-muted)]">
            {page.featuredLink.description}
          </p>
        </section>
      ) : null}

      <section className="mt-12">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          {page.headings?.workflows ?? "What you can do"}
        </h2>
        <ol className="mt-5 grid gap-4 md:grid-cols-3">
          {page.workflows.map((workflow, index) => (
            <li
              key={workflow.title}
              className="rounded-lg border border-[var(--color-border-subtle)] bg-white p-5"
            >
              <span className="font-mono text-sm tabular-nums text-[var(--color-brand-accent)]">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="mt-4 text-base font-semibold text-neutral-950">
                {workflow.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-[var(--color-brand-muted)]">
                {workflow.description}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {page.showMetrics ? <MetricsSection page={page} /> : null}

      <div className="mt-12 grid gap-5 md:grid-cols-2">
        <ListSection
          title={page.headings?.useCases ?? "Use cases"}
          items={page.useCases}
        />
        <ListSection
          title={page.headings?.differentiators ?? "Why OpenSEO"}
          items={page.differentiators}
        />
      </div>

      {page.contextSections ? (
        <ContextSections
          sections={page.contextSections}
          image={page.contextImage}
        />
      ) : null}

      {page.guides ? <GuidesSection guides={page.guides} /> : null}

      <section className="mt-12">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          {page.headings?.related ?? "Related features"}
        </h2>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {page.related.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-lg border border-[var(--color-border-subtle)] bg-white p-4 text-sm font-medium text-neutral-950 transition-colors hover:border-neutral-900"
            >
              {item.label}
              <span
                aria-hidden="true"
                className="ml-1 text-[var(--color-brand-accent)]"
              >
                &rarr;
              </span>
            </a>
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          {page.headings?.faq ?? "FAQ"}
        </h2>
        <div className="mt-5 divide-y divide-[var(--color-border-subtle)] rounded-lg border border-[var(--color-border-subtle)] bg-white">
          {page.faqs.map((faq) => (
            <div key={faq.question} className="p-5">
              <h3 className="text-sm font-semibold text-neutral-900">
                {faq.question}
              </h3>
              <p className="mt-1.5 text-sm leading-6 text-[var(--color-brand-muted)]">
                {faq.answer}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12 rounded-xl border border-[var(--color-border-subtle)] bg-white p-6 md:p-8">
        <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
          Try OpenSEO
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-brand-muted)]">
          The open source alternative to bloated, expensive, legacy SEO tools.
        </p>
        <div className="mt-4">
          <a
            href="https://app.openseo.so/sign-up"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-neutral-950 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
          >
            Try OpenSEO
            <span aria-hidden="true" className="ml-2">
              &rarr;
            </span>
          </a>
        </div>
      </section>

      {page.structuredData
        ? buildFeatureJsonLd(page).map((block) => (
            <script
              key={block["@type"]}
              type="application/ld+json"
              dangerouslySetInnerHTML={{ __html: JSON.stringify(block) }}
            />
          ))
        : null}
    </article>
  );
}

function ToolCallout({
  callout,
}: {
  callout: NonNullable<FeaturePage["toolCallout"]>;
}) {
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
        {callout.title}
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-brand-muted)]">
        {callout.description}
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {callout.links.map((link) => (
          <a
            key={link.href}
            href={link.href}
            className="rounded-lg border border-[var(--color-border-subtle)] bg-white p-5 transition-colors hover:border-neutral-900"
          >
            <h3 className="text-base font-semibold text-neutral-950">
              {link.title}
              <span
                aria-hidden="true"
                className="ml-1 text-[var(--color-brand-accent)]"
              >
                &rarr;
              </span>
            </h3>
            <p className="mt-2 text-sm leading-6 text-[var(--color-brand-muted)]">
              {link.description}
            </p>
          </a>
        ))}
      </div>
    </section>
  );
}

function ContextSections({
  sections,
  image,
}: {
  sections: NonNullable<FeaturePage["contextSections"]>;
  image: FeaturePage["contextImage"];
}) {
  return (
    <div className="mt-12 space-y-10">
      {sections.map((section, index) => (
        <section key={section.title} className="max-w-3xl">
          <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
            {section.title}
          </h2>
          <p className="mt-3 text-base leading-7 text-neutral-700">
            {section.body}
            {section.link ? (
              <>
                {" "}
                <a
                  href={section.link.href}
                  className="font-medium text-neutral-950 underline decoration-[var(--color-brand-accent)] underline-offset-4"
                >
                  {section.link.label}
                </a>
                .
              </>
            ) : null}
          </p>
          {index === 0 && image ? (
            <figure className="mt-6">
              <img
                src={image.src}
                alt={image.alt}
                width={image.width}
                height={image.height}
                loading="lazy"
                decoding="async"
                className="w-full rounded-lg border border-[var(--color-border-subtle)]"
              />
              <figcaption className="mt-2 text-sm text-[var(--color-brand-muted)]">
                {image.caption}
              </figcaption>
            </figure>
          ) : null}
        </section>
      ))}
    </div>
  );
}

function buildFeatureJsonLd(page: FeaturePage) {
  const path = `/features/${page.slug}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: `OpenSEO ${page.eyebrow}`,
      applicationCategory: "SEO",
      operatingSystem: "Web",
      url: toCanonicalUrl(path),
      description: page.description,
      offers: {
        "@type": "Offer",
        price: "10",
        priceCurrency: "USD",
      },
      provider: {
        "@type": "Organization",
        name: "OpenSEO",
        url: SITE_URL,
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
    buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Features", path: "/features" },
      { name: page.eyebrow, path },
    ]),
  ];
}

function FeatureImage({ page }: FeaturePageProps) {
  return (
    <figure className="mt-10 rounded-xl border border-[var(--color-border-subtle)] bg-white p-3">
      <img
        src={`/features/${page.slug}/openseo-${page.slug}.webp`}
        alt={page.screenshotAlt}
        width={2880}
        height={1800}
        loading="eager"
        decoding="async"
        className="aspect-[16/10] w-full rounded-lg border border-[#ebe4da] object-cover object-top"
      />
      <figcaption className="px-1 pt-2 text-[11px] text-[var(--color-brand-muted)]">
        {page.eyebrow} in an OpenSEO demo project.
      </figcaption>
    </figure>
  );
}

function MetricsSection({ page }: FeaturePageProps) {
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
        {page.headings?.metrics ?? "Data you can act on"}
      </h2>
      <dl className="mt-5 grid overflow-hidden rounded-lg border border-[var(--color-border-subtle)] bg-white sm:grid-cols-2 md:grid-cols-4">
        {page.metrics.map((metric, index) => (
          <div
            key={metric.label}
            className={[
              "p-5",
              index > 0 && "border-t border-[var(--color-border-subtle)]",
              index % 2 === 1 &&
                "sm:border-l sm:border-[var(--color-border-subtle)]",
              index > 1 && "sm:border-t",
              index > 0 &&
                "md:border-l md:border-t-0 md:border-[var(--color-border-subtle)]",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <dt className="text-xs text-[var(--color-brand-muted)]">
              {metric.label}
            </dt>
            <dd className="mt-1 text-sm font-semibold text-neutral-950">
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function GuidesSection({
  guides,
}: {
  guides: NonNullable<FeaturePage["guides"]>;
}) {
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">
        {guides.title}
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-brand-muted)]">
        {guides.description}
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {guides.items.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="rounded-lg border border-[var(--color-border-subtle)] bg-white p-5 transition-colors hover:border-neutral-900"
          >
            <h3 className="text-base font-semibold text-neutral-950">
              {item.label}
              <span
                aria-hidden="true"
                className="ml-1 text-[var(--color-brand-accent)]"
              >
                &rarr;
              </span>
            </h3>
            <p className="mt-2 text-sm leading-6 text-[var(--color-brand-muted)]">
              {item.description}
            </p>
          </a>
        ))}
      </div>
      <div className="mt-4">
        <a
          href={guides.cta.href}
          className="text-sm font-medium text-neutral-950 underline decoration-[var(--color-brand-accent)] underline-offset-4"
        >
          {guides.cta.label}
          <span aria-hidden="true" className="ml-1">
            &rarr;
          </span>
        </a>
      </div>
    </section>
  );
}

function ListSection({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="rounded-lg border border-[var(--color-border-subtle)] bg-white p-5">
      <h2 className="text-xl font-semibold tracking-tight text-neutral-950">
        {title}
      </h2>
      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5 text-sm text-neutral-700">
            <span
              aria-hidden="true"
              className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-brand-accent)]"
            />
            <span className="leading-6">{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
