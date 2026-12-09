import { useQuery } from "@tanstack/react-query";
import { getGuidelineResults } from "@/serverFunctions/audit";
import { Spinner } from "@/client/components/optic";
import { QueryState } from "@/client/components/QueryState";
import { GuidelinesView } from "@/client/features/audit/results/GuidelinesView";

/**
 * Loads the guideline evaluation on its own, only when the tab is opened.
 *
 * Deliberately not folded into `getAuditResults`: that call already returns
 * every page, Lighthouse row and issue for the audit in one unpaginated
 * payload, and most audits have no guideline evaluation at all.
 */
export function GuidelinesTab({
  projectId,
  auditId,
}: {
  projectId: string;
  auditId: string;
}) {
  const query = useQuery({
    queryKey: ["guidelineResults", projectId, auditId],
    queryFn: () => getGuidelineResults({ data: { projectId, auditId } }),
  });

  return (
    <div className="fk-gl">
      <QueryState
        query={query}
        errorFallback="Could not load the guideline evaluation."
        loading={
          <div className="o-load-line" role="status">
            <Spinner />
            <span>Loading content guideline verdicts</span>
          </div>
        }
      >
        {(data) => (
          <GuidelinesView
            evaluations={data?.evaluations ?? []}
            results={data?.results ?? []}
            engines={data?.engines ?? ["google"]}
          />
        )}
      </QueryState>
    </div>
  );
}
