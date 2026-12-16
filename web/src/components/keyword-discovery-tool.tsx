import { countryLabel } from "@/lib/free-tools/countries";
import {
  CountrySelect,
  FIELD_CLASS,
  FieldLabel,
  SubmitButton,
  ToolForm,
} from "@/lib/free-tools/form";
import { KeywordTable } from "@/lib/free-tools/keyword-table";
import type { KeywordIdea, RankedKeywordRow } from "@/lib/free-tools/labs";
import { formatCount, MetricGrid } from "@/lib/free-tools/metric-grid";
import { ToolTable } from "@/lib/free-tools/tool-table";
import { UpsellCard } from "@/lib/free-tools/upsell-card";
import { useToolRun } from "@/lib/free-tools/use-tool-run";

type Result =
  | { target: string; locationCode: number; keywords: RankedKeywordRow[] }
  | {
      keyword: string;
      locationCode: number;
      seed: KeywordIdea | null;
      keywords: KeywordIdea[];
    };

export function KeywordDiscoveryTool({
  tool,
}: {
  tool: "competitor-keyword-finder" | "keyword-generator";
}) {
  const competitor = tool === "competitor-keyword-finder";
  const fieldName = competitor ? "target" : "keyword";
  const { status, errorMessage, result, run } = useToolRun<Result>(
    tool,
    `/api/${tool}`,
  );
  return (
    <div>
      <ToolForm
        onSubmit={run}
        input={(fields) => ({
          [fieldName]: fields.get(fieldName),
          locationCode: Number(fields.get("country")),
        })}
        status={status}
        errorMessage={errorMessage}
      >
        <div
          className={
            competitor
              ? "grid gap-3 md:grid-cols-[2fr_1fr]"
              : "grid gap-3 md:grid-cols-[2fr_1fr_auto] md:items-end"
          }
        >
          <div>
            <FieldLabel htmlFor={`${tool}-input`}>
              {competitor ? "Competitor domain" : "Topic or keyword"}
            </FieldLabel>
            <input
              id={`${tool}-input`}
              name={fieldName}
              type="text"
              inputMode={competitor ? "url" : "text"}
              autoComplete="off"
              required
              maxLength={competitor ? 300 : 100}
              placeholder={
                competitor ? "competitor.com" : "e.g. email marketing"
              }
              disabled={status === "loading"}
              className={`mt-1 ${FIELD_CLASS}`}
            />
          </div>
          <div>
            <FieldLabel htmlFor={`${tool}-country`}>Country</FieldLabel>
            <div className="mt-1">
              <CountrySelect
                id={`${tool}-country`}
                disabled={status === "loading"}
              />
            </div>
          </div>
          <div className={competitor ? "md:col-span-2" : undefined}>
            <SubmitButton
              status={status}
              idleLabel={
                competitor ? "Find competitor keywords" : "Find keywords"
              }
              loadingLabel="Finding keywords…"
            />
          </div>
        </div>
      </ToolForm>
      {status === "done" && result ? (
        <section className="mt-6 space-y-4" aria-label="Keyword results">
          {"target" in result ? (
            <>
              <h2 className="break-words text-xl font-semibold text-neutral-950">
                {`Top keywords for ${result.target}`}
              </h2>
              <p className="text-sm leading-6 text-[var(--color-brand-muted)]">
                Volume shows estimated monthly searches (
                {countryLabel(result.locationCode)}). Difficulty runs from 0 to
                100, where lower scores mean less competition. A dash means data
                is unavailable.
              </p>
            </>
          ) : (
            <>
              <h2 className="break-words text-lg font-semibold tracking-tight text-neutral-950">
                Keyword results for{" "}
                <span className="text-[var(--color-brand-accent)]">
                  {result.keyword}
                </span>
              </h2>
              <MetricGrid
                metrics={[
                  {
                    label: "Monthly searches",
                    value: formatCount(result.seed?.searchVolume),
                    tip: `Estimated monthly Google searches (${countryLabel(result.locationCode)}). A dash means no estimate is available.`,
                  },
                  {
                    label: "Keyword difficulty",
                    value: formatCount(result.seed?.difficulty),
                    tip: "Difficulty ranges from 0 to 100. Lower scores mean less competition. A dash means no estimate is available.",
                  },
                ]}
              />
            </>
          )}
          {"target" in result ? (
            <KeywordTable rows={result.keywords} />
          ) : result.keywords.length ? (
            <>
              <h3 className="pt-2 text-base font-semibold text-neutral-950">
                Related keyword ideas ({result.keywords.length})
              </h3>
              <ToolTable label="Related keyword ideas">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-xs text-[var(--color-brand-muted)]">
                      <th className="p-2.5 font-medium sm:px-4 sm:py-3">
                        Keyword
                      </th>
                      <th className="p-2.5 font-medium sm:px-4 sm:py-3">
                        Volume
                      </th>
                      <th className="p-2.5 font-medium sm:px-4 sm:py-3">
                        Difficulty
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {result.keywords.map((row) => (
                      <tr key={row.keyword}>
                        <td className="max-w-[320px] p-2.5 font-medium [overflow-wrap:anywhere] sm:px-4 sm:py-3">
                          {row.keyword}
                        </td>
                        <td className="whitespace-nowrap p-2.5 tabular-nums sm:px-4 sm:py-3">
                          {formatCount(row.searchVolume)}
                        </td>
                        <td className="whitespace-nowrap p-2.5 tabular-nums sm:px-4 sm:py-3">
                          {formatCount(row.difficulty)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ToolTable>
            </>
          ) : (
            <p className="rounded-lg border border-[var(--color-border-subtle)] bg-white p-5 text-sm">
              No related ideas found. Try a broader topic or another country.
            </p>
          )}
          <UpsellCard tool={tool} cta="Continue keyword research">
            Explore more keywords and save the ones worth pursuing in OpenSEO.
          </UpsellCard>
        </section>
      ) : null}
    </div>
  );
}
