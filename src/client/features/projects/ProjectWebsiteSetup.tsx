import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SparkleIcon } from "@phosphor-icons/react";
import { Panel, Spinner } from "@/client/components/optic";
import { Input } from "@/client/components/ui/input";
import { Field, FieldLabel } from "@/client/components/ui/field";
import { Note } from "@/client/features/settings/optic/layout";
import { InsufficientCreditsError } from "@/client/features/billing/InsufficientCreditsError";
import { getErrorCode } from "@/client/lib/error-messages";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { aiResearchSetupQueryOptions } from "@/client/features/ai-visibility/shared";
import { startAiResearchSetup } from "@/serverFunctions/ai-visibility";

/**
 * Names the project's website and starts AI visibility setup on the server.
 * The project then has a website, so the setup gate takes over: it shows the
 * research, and its review, again after a reload.
 */
export function ProjectWebsiteSetup({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [website, setWebsite] = useState("");
  const start = useMutation({
    mutationFn: () => startAiResearchSetup({ data: { projectId, website } }),
    onSuccess: async (setup) => {
      queryClient.setQueryData(
        aiResearchSetupQueryOptions(projectId).queryKey,
        setup,
      );
      await queryClient.invalidateQueries({
        queryKey: projectsQueryOptions().queryKey,
      });
    },
  });
  return (
    <Panel labelledBy="website-setup-title">
      <form
        className="o-msg o-msg-page"
        onSubmit={(event) => {
          event.preventDefault();
          start.mutate();
        }}
      >
        <span className="o-ic">
          <SparkleIcon aria-hidden />
        </span>
        <h3 id="website-setup-title">Set up AI visibility</h3>
        <p>
          We’ll research your brand and find the most relevant topics to
          monitor.
        </p>
        <Field className="mt-4 max-w-[400px]">
          <FieldLabel htmlFor="project-website">Website URL</FieldLabel>
          <Input
            id="project-website"
            inputMode="url"
            autoComplete="url"
            placeholder="example.com"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            required
            // Spaces alone pass `required`; the browser stops those too.
            pattern=".*\S.*"
            title="Enter your website, like example.com"
          />
        </Field>
        {getErrorCode(start.error) === "INSUFFICIENT_CREDITS" ? (
          <div className="mt-4">
            <InsufficientCreditsError title="We couldn’t research this website" />
          </div>
        ) : (
          start.isError && (
            <div className="mt-4">
              <Note tone="bad">
                We couldn’t start researching this website. Check the URL, then
                try again.
              </Note>
            </div>
          )
        )}
        <div className="o-actions">
          {/* Enabled while empty: the required field says what's missing. */}
          <button
            type="submit"
            className="o-btn o-btn-primary"
            disabled={start.isPending}
          >
            {start.isPending ? <Spinner size="xs" /> : null}
            Start research
          </button>
          <span className="o-setup-note">
            {isEveryAppClientAuthMode()
              ? "Research and a first run of your prompts use the DataForSEO and OpenRouter keys on your Every App gateway."
              : "Research and a first run of your prompts use usage credits."}
          </span>
        </div>
      </form>
    </Panel>
  );
}
