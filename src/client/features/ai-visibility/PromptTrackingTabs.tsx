import { useNavigate } from "@tanstack/react-router";
import { Seg } from "@/client/components/optic";

export const PROMPT_TRACKING_TABS = [
  { value: "prompts", label: "Prompts" },
  { value: "competitors", label: "Competitors" },
  { value: "citations", label: "Citations" },
] as const;
export type PromptTrackingTab = (typeof PROMPT_TRACKING_TABS)[number]["value"];

/**
 * Switches the tracking page's main panel between prompts, competitors and
 * citations. It sits where the panel's title would, and the view is kept in
 * the URL.
 */
export function ViewSwitch({
  projectId,
  tab,
  counts,
}: {
  projectId: string;
  tab: PromptTrackingTab;
  counts: Partial<Record<PromptTrackingTab, number>>;
}) {
  const navigate = useNavigate();
  return (
    <Seg
      label="View"
      value={tab}
      onChange={(next) =>
        void navigate({
          to: "/p/$projectId/ai-visibility",
          params: { projectId },
          // Like other tabbed pages, Back leaves the page.
          replace: true,
          search: { tab: next === "prompts" ? undefined : next },
        })
      }
      options={PROMPT_TRACKING_TABS.map((item) => ({
        value: item.value,
        label: (
          <>
            {item.label}
            {counts[item.value] != null ? (
              <span className="av-seg-count">{counts[item.value]}</span>
            ) : null}
          </>
        ),
      }))}
    />
  );
}
