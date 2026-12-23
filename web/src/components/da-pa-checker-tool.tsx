import { FIELD_CLASS, SubmitButton, ToolForm } from "@/lib/free-tools/form";
import { useToolRun } from "@/lib/free-tools/use-tool-run";

type RankResult = {
  domain: string;
  page: string;
  domainRank: number | null;
  pageRank: number | null;
};

export function DaPaCheckerTool() {
  const { status, errorMessage, result, run } = useToolRun<RankResult>(
    "da-pa-checker",
    "/api/da-pa-checker",
  );
  return (
    <div>
      <ToolForm
        onSubmit={run}
        input={(fields) => ({ target: fields.get("target") })}
        status={status}
        errorMessage={errorMessage}
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="rank-target" className="sr-only">
            Public domain or page URL
          </label>
          <input
            id="rank-target"
            name="target"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder="Domain or public page URL"
            disabled={status === "loading"}
            className={FIELD_CLASS}
          />
          <SubmitButton status={status} idleLabel="Check both ranks" />
        </div>
      </ToolForm>

      {status === "done" && result ? (
        <section aria-live="polite" className="mt-6">
          <dl className="grid gap-3 min-[360px]:grid-cols-2">
            {[
              {
                label: "Domain Rank",
                target: result.domain,
                score: result.domainRank,
              },
              {
                label: "Page Rank",
                target: result.page,
                score: result.pageRank,
              },
            ].map(({ label, target, score }) => (
              <div
                key={label}
                className="min-w-0 rounded-lg border border-[var(--color-border-subtle)] bg-white p-3 sm:p-5"
              >
                <dt className="text-balance text-sm font-medium text-neutral-950">
                  {label}
                </dt>
                <dd className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-neutral-950 sm:text-3xl">
                  {score === null ? (
                    "No data"
                  ) : (
                    <>
                      {score}
                      <span className="text-lg font-normal text-[var(--color-brand-muted)]">
                        {" "}
                        / 100
                      </span>
                    </>
                  )}
                </dd>
                <dd className="mt-2 text-sm text-[var(--color-brand-muted)] [overflow-wrap:anywhere]">
                  {target}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}
