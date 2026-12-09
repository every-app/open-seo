import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { getAiVisibilitySources } from "@/serverFunctions/ai-visibility";
import { updateProjectContext } from "@/serverFunctions/projectContext";
import type { AiTrackerState } from "@/shared/ai-visibility";
import { aiVisibilityKey } from "./shared";
import { Favicon } from "@/client/components/optic";

/** Third-party domains cited most often in the run; add them to shared context. */
export function SuggestedCompetitors({
  projectId,
  state,
  runId,
}: {
  projectId: string;
  state: AiTrackerState;
  runId: string;
}) {
  const queryClient = useQueryClient();
  const sources = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "sources", "suggested", runId],
    queryFn: () =>
      getAiVisibilitySources({
        data: {
          projectId,
          runId,
          groupBy: "domain",
          ownership: "other",
          branded: "all",
          limit: 25,
        },
      }),
  });
  const add = useMutation({
    mutationFn: async (domain: string) => {
      await updateProjectContext({
        data: { projectId, updates: [{ addCompetitors: [{ domain }] }] },
      });
    },
    onSuccess: (_, domain) => {
      toast.success(`${domain} added as a competitor`);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: aiVisibilityKey(projectId) }),
        queryClient.invalidateQueries({
          queryKey: ["projectContext", projectId],
        }),
      ]);
    },
  });
  // Hide your brand, tracked competitors and well-known platforms.
  const hidden = new Set([
    ...NOT_COMPETITORS,
    ...state.brands.map((brand) => bare(brand.domain)),
  ]);
  const rows = (sources.data?.rows ?? []).filter(
    (row) => !hidden.has(bare(row.domain)),
  );
  if (!rows.length) return null;
  const top = rows.slice(0, 5);
  return (
    <section className="av-suggest" aria-labelledby="av-suggest-title">
      <div className="av-suggest-head">
        <h3 className="o-sub-title" id="av-suggest-title">
          Suggested competitors
        </h3>
        <span className="o-hint">
          Other sites AI answers cite most for your prompts
        </span>
      </div>
      <ul className="av-suggest-list">
        {top.map((row) => (
          <li key={row.key}>
            <Favicon domain={row.domain} />
            <span className="av-suggest-domain">{row.domain}</span>
            <span className="av-suggest-count">
              Cited in {row.answerCount}{" "}
              {row.answerCount === 1 ? "answer" : "answers"}
            </span>
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              disabled={add.isPending}
              onClick={() => add.mutate(row.domain)}
            >
              <PlusIcon aria-hidden />
              Add
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Project context stores competitor domains without "www.".
function bare(domain: string) {
  return domain.replace(/^www\./, "");
}

// Review, social, reference and publishing platforms AI answers often cite.
// They are sources, not competitors.
const NOT_COMPETITORS = [
  "reddit.com",
  "youtube.com",
  "wikipedia.org",
  "en.wikipedia.org",
  "quora.com",
  "medium.com",
  "linkedin.com",
  "x.com",
  "twitter.com",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "github.com",
  "stackoverflow.com",
  "producthunt.com",
  "g2.com",
  "capterra.com",
  "trustpilot.com",
  "trustradius.com",
  "getapp.com",
  "softwareadvice.com",
  "gartner.com",
  "forbes.com",
  "techradar.com",
  "zapier.com",
  "google.com",
  "support.google.com",
];
