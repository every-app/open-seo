import { useId, useState } from "react";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderDashedIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { z } from "zod";
import { revalidateLogic } from "@tanstack/react-form";
import { Btn, ConfirmAction, SectionMessage } from "@/client/components/optic";
import { useAppForm } from "@/client/components/form/useAppForm";
import {
  aiTrackerQueryOptions,
  aiVisibilityKey,
} from "@/client/features/ai-visibility/shared";
import { EmbedSettings } from "@/client/features/embeds/EmbedSettings";
import { ProjectMarketFields } from "@/client/features/projects/ProjectMarketFields";
import {
  GhostRows,
  LoadError,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import {
  clearLastProjectId,
  getLastProjectId,
} from "@/client/lib/active-project";
import { getFieldError } from "@/client/lib/forms";
import { toastInitialAudit } from "@/client/features/projects/initialAuditToast";
import { archiveProject, updateProject } from "@/serverFunctions/projects";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import { isDefaultProjectName } from "@/shared/ai-visibility";
import type { ProjectSummary } from "./types";

export function ProjectGeneralSettings({ projectId }: { projectId: string }) {
  const projectsQuery = useQuery(projectsQueryOptions());
  const projects = projectsQuery.data;

  if (projectsQuery.isPending) {
    return (
      <Section title="General">
        <GhostRows rows={3} label="Loading the project" />
      </Section>
    );
  }
  if (!projects) {
    return (
      <Section title="General">
        <LoadError
          error={projectsQuery.error}
          fallback="Failed to load the project."
          onRetry={() => void projectsQuery.refetch()}
          retrying={projectsQuery.isFetching}
        />
      </Section>
    );
  }
  const project = projects.find((entry) => entry.id === projectId);
  if (!project) {
    return (
      <Section title="General">
        <SectionMessage
          icon={FolderDashedIcon}
          title="This project was not found"
        >
          It may have been archived or deleted. Pick another one on the Projects
          page.
        </SectionMessage>
      </Section>
    );
  }
  return (
    <>
      {projectsQuery.isError ? (
        <LoadError
          error={projectsQuery.error}
          fallback="Failed to refresh the project."
          onRetry={() => void projectsQuery.refetch()}
          retrying={projectsQuery.isFetching}
        />
      ) : null}
      {/* key resets the form's local state when switching between projects */}
      <GeneralSection key={project.id} project={project} />
      <EmbedSettings projectId={project.id} />
      <ArchiveSection project={project} canArchive={projects.length > 1} />
    </>
  );
}

const generalSchema = z.object({
  name: z.string().trim().min(1, "Enter a project name."),
  domain: z.string(),
  market: z.object({ locationCode: z.number(), languageCode: z.string() }),
});

function GeneralSection({ project }: { project: ProjectSummary }) {
  const queryClient = useQueryClient();
  const nameId = useId();
  const domainId = useId();
  const [keepBrand, setKeepBrand] = useState(false);

  const updateMutation = useMutation({
    mutationFn: (values: z.infer<typeof generalSchema>) =>
      updateProject({
        data: {
          projectId: project.id,
          name: values.name.trim(),
          // Keep tracking saves the old name as the brand, with the rename.
          brandName:
            keepBrand && values.name.trim() !== project.name
              ? project.name
              : undefined,
          domain: values.domain.trim() || undefined,
          ...values.market,
        },
      }),
    onSuccess: async (saved) => {
      if (
        saved.locationCode !== project.locationCode ||
        saved.languageCode !== project.languageCode
      ) {
        // An omitted market in a search URL now means something different.
        // Drop the in-memory results without automatically rerunning paid
        // searches. The server checks the resolved market on disk restores.
        for (const feature of [
          "keywordResearch",
          "serpAnalysis",
          "domain-overview",
          "domain-keywords",
          "domain-pages",
        ]) {
          queryClient.removeQueries({ queryKey: [feature, project.id] });
          queryClient.removeQueries({
            queryKey: ["search-preview", feature, project.id],
          });
        }
      }
      await queryClient.invalidateQueries({
        queryKey: projectsQueryOptions().queryKey,
      });
      await queryClient.invalidateQueries({
        queryKey: ["dashboardActivation", project.id],
      });
      await queryClient.invalidateQueries({
        queryKey: ["dashboardOverview", project.id],
      });
      await queryClient.invalidateQueries({
        queryKey: aiVisibilityKey(project.id),
      });
      setKeepBrand(false);
      toast.success("Project updated");
      toastInitialAudit(saved.initialAudit);
    },
  });

  const form = useAppForm({
    defaultValues: {
      name: project.name,
      domain: project.domain ?? "",
      market: {
        locationCode: project.locationCode,
        languageCode: project.languageCode,
      },
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: generalSchema },
    onSubmit: async ({ value, formApi }) => {
      await updateMutation.mutateAsync(value);
      // The saved values are the new baseline, so Save disables again. An edit
      // made while the save ran replaces the values object, and then the form
      // keeps that edit and Save stays on.
      if (formApi.state.values === value) formApi.reset(value);
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <Section
          title="General"
          footer={
            <>
              <form.Subscribe selector={(state) => state.values.name}>
                {(name) => (
                  <BrandChangeNote
                    project={project}
                    name={name}
                    keeping={keepBrand}
                    onKeep={() => setKeepBrand(true)}
                  />
                )}
              </form.Subscribe>
              <form.Subscribe
                selector={(state) => [state.isDefaultValue, state.isSubmitting]}
              >
                {([isDefaultValue, isSubmitting]) => (
                  <Btn
                    type="submit"
                    variant="primary"
                    disabled={isDefaultValue}
                    pending={isSubmitting}
                  >
                    Save changes
                  </Btn>
                )}
              </form.Subscribe>
            </>
          }
        >
          <form.Field name="name">
            {(field) => {
              const error = getFieldError(field.state.meta.errors);
              return (
                <Row
                  field
                  label="Name"
                  htmlFor={nameId}
                  error={error}
                  hintId={`${nameId}-hint`}
                >
                  <input
                    id={nameId}
                    className="o-input"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    maxLength={120}
                    required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${nameId}-hint` : undefined}
                  />
                </Row>
              );
            }}
          </form.Field>

          <form.Field name="domain">
            {(field) => (
              <Row
                field
                label={
                  <>
                    Website<span className="o-ws-opt">optional</span>
                  </>
                }
                htmlFor={domainId}
                description={
                  isEveryAppClientAuthMode()
                    ? "Adding your website starts a 50-page site audit."
                    : "Adding your website starts a 50-page scan with JavaScript rendering. Rendering uses your credits."
                }
              >
                <input
                  id={domainId}
                  className="o-input"
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  placeholder="example.com"
                  maxLength={255}
                />
              </Row>
            )}
          </form.Field>

          <form.Field name="market">
            {(field) => (
              <Row
                field
                labeled
                label="Market"
                description="Keyword, SERP, and domain data uses this country and language unless a call asks for a different one."
              >
                <ProjectMarketFields
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              </Row>
            )}
          </form.Field>
        </Section>
      </form.Form>
    </form.AppForm>
  );
}

/**
 * With no brand name saved, Prompt Tracking follows the project name. This says
 * so before a rename saves, for projects it would affect.
 */
function BrandChangeNote({
  project,
  name,
  keeping,
  onKeep,
}: {
  project: ProjectSummary;
  name: string;
  keeping: boolean;
  onKeep: () => void;
}) {
  const renamed = name.trim();
  const changing =
    !project.brandName &&
    !!renamed &&
    renamed !== project.name &&
    !isDefaultProjectName(project.name) &&
    !isDefaultProjectName(renamed);
  const tracker = useQuery({
    ...aiTrackerQueryOptions(project.id),
    enabled: changing,
  });
  if (!changing || !tracker.data?.configured) return null;
  if (keeping)
    return (
      <p className="o-ws-foot-note">
        We’ll keep tracking “{project.name}” in AI search.
      </p>
    );
  return (
    <p className="o-ws-foot-note">
      We’ll start checking for “{renamed}” in AI search.{" "}
      <button
        type="button"
        className="o-ws-link o-ws-text-btn"
        onClick={onKeep}
      >
        Keep tracking “{project.name}”
      </button>
    </p>
  );
}

function ArchiveSection({
  project,
  canArchive,
}: {
  project: ProjectSummary;
  canArchive: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const archiveMutation = useMutation({
    mutationFn: () => archiveProject({ data: { projectId: project.id } }),
    onSuccess: async () => {
      if (getLastProjectId() === project.id) clearLastProjectId();
      await queryClient.invalidateQueries({
        queryKey: projectsQueryOptions().queryKey,
      });
      toast.success("Project archived");
      setConfirming(false);
      // Re-resolve to a remaining project via the landing redirect.
      void navigate({ to: "/" });
    },
  });

  return (
    <Section title="Archive">
      <Row
        label="Archive this project"
        description={
          canArchive
            ? "It leaves your workspace and its scheduled rank tracking stops. You can restore it later from the Projects page."
            : "You can't archive your only project."
        }
      >
        <Btn
          variant="danger"
          size="sm"
          disabled={!canArchive}
          aria-label={`Archive ${project.name}`}
          onClick={() => setConfirming(true)}
        >
          Archive project
        </Btn>
      </Row>
      {confirming ? (
        <ConfirmAction
          title={`Archive “${project.name}”?`}
          confirmLabel="Archive project"
          pending={archiveMutation.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={() => archiveMutation.mutate()}
        >
          It leaves your workspace and its scheduled rank tracking stops. Its
          data stays, and you can restore it from the Projects page.
        </ConfirmAction>
      ) : null}
    </Section>
  );
}
