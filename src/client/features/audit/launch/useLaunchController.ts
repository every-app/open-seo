import { useAuditSchedule, scheduleRefresh } from "../useAuditSchedule";
import { AuditStatus } from "@/shared/audit-status";
import { useRef, useState } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  deleteAudit,
  getAuditHistory,
  startAudit,
} from "@/serverFunctions/audit";
import {
  DEFAULT_LAUNCH_FORM_VALUES,
  getMaxPagesLimit,
  clampMaxPagesInput,
  type LaunchFormValues,
} from "@/client/features/audit/launch/types";
import {
  createFormValidationErrors,
  shouldValidateFieldOnChange,
} from "@/client/lib/forms";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { renderingCreditsNeededText } from "@/shared/audit-rendering";
import { useAuditCapabilities } from "@/client/features/audit/shared";
import {
  excludePathsSchema,
  findExcludingPath,
  splitExcludePathsInput,
} from "@/shared/audit-exclude-paths";
import {
  AUDIT_SCOPE_SUBFOLDER_PATH_ERROR,
  defaultAuditCrawlScope,
  extractAuditPathPrefix,
  type AuditCrawlScope,
} from "@/shared/audit-scope";

function getUrlError(
  value: LaunchFormValues,
  validate: { url: boolean; scope: boolean },
) {
  if (!value.url.trim()) {
    return validate.url ? "Please enter a URL." : null;
  }
  if (
    validate.scope &&
    value.scope === "subfolder" &&
    !extractAuditPathPrefix(value.url)
  ) {
    return AUDIT_SCOPE_SUBFOLDER_PATH_ERROR;
  }
  return null;
}

function getLaunchValidationErrors(
  value: LaunchFormValues,
  // Untouched fields stay quiet until the form is submitted.
  validate: { url: boolean; scope: boolean; excludePaths: boolean },
) {
  return createFormValidationErrors({
    fields: {
      url: getUrlError(value, validate),
      excludePathsInput: validate.excludePaths
        ? getExcludePathsError(value)
        : null,
    },
  });
}

function getExcludePathsError(value: LaunchFormValues) {
  const parsed = excludePathsSchema.safeParse(
    splitExcludePathsInput(value.excludePathsInput),
  );
  if (!parsed.success) return parsed.error.issues[0].message;
  // The form takes a bare domain; the server adds the scheme the same way.
  const url = value.url.trim();
  const excludingPath = findExcludingPath(
    parsed.data,
    /^https?:\/\//i.test(url) ? url : `https://${url}`,
  );
  return excludingPath
    ? `"${excludingPath}" excludes the URL the audit starts from.`
    : null;
}

export function useLaunchController({
  projectId,
  initialUrl,
  isFreePlan,
  onAuditStarted,
}: {
  projectId: string;
  initialUrl: string;
  isFreePlan: boolean;
  onAuditStarted: (auditId: string) => void;
}) {
  const scheduleQuery = useAuditSchedule(projectId);
  const historyQuery = useQuery({
    queryKey: ["audit-history", projectId],
    queryFn: () => getAuditHistory({ data: { projectId } }),
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    // Keep in-progress rows live so status and page counts don't need a reload.
    refetchInterval: (query) =>
      query.state.data?.some((audit) => audit.status === AuditStatus.Running)
        ? 5000
        : scheduleRefresh(scheduleQuery.data?.schedule?.nextRunAt),
  });
  const { startMutation, deleteMutation } = useLaunchMutations({ projectId });
  // Pages of a large crawl waiting for the user to confirm it.
  const [largeCrawlPages, setLargeCrawlPages] = useState<number | null>(null);
  const [outOfCredits, setOutOfCredits] = useState(false);
  const largeCrawlConfirmed = useRef(false);
  const fields = useAuditFields(
    projectId,
    isFreePlan,
    {
      ...DEFAULT_LAUNCH_FORM_VALUES,
      url: initialUrl,
      scope: defaultAuditCrawlScope(initialUrl),
    },
    async (value, effectiveMaxPages) => {
      if (effectiveMaxPages > 500 && !largeCrawlConfirmed.current) {
        setLargeCrawlPages(effectiveMaxPages);
        return;
      }
      largeCrawlConfirmed.current = false;

      try {
        const result = await startMutation.mutateAsync({
          projectId,
          startUrl: value.url,
          scope: value.scope,
          maxPages: effectiveMaxPages,
          lighthouseStrategy: value.runLighthouse ? "auto" : "none",
          renderJavaScript: value.renderJavaScript,
          excludePaths: splitExcludePathsInput(value.excludePathsInput),
        });
        if (result.alreadyRunning) {
          toast.info("A scheduled audit is running.", {
            action: {
              label: "View audit",
              onClick: () => onAuditStarted(result.auditId),
            },
          });
          return;
        }
        toast.success("Audit started!");
        onAuditStarted(result.auditId);
      } catch (error) {
        // Starting an audit refuses for credits only when the rendering hold
        // does not fit, so the form can say how much the audit needs.
        const creditsShort =
          value.renderJavaScript &&
          getErrorCode(error) === "INSUFFICIENT_CREDITS";
        setOutOfCredits(creditsShort);
        const message = creditsShort
          ? renderingCreditsNeededText(effectiveMaxPages)
          : getStandardErrorMessage(error, "Failed to start audit");
        return message;
      }
    },
  );

  const renderJavaScript = useStore(
    fields.launchForm.store,
    (state) => state.values.renderJavaScript,
  );
  return {
    ...fields,
    historyQuery,
    scheduleQuery,
    renderJavaScript,
    deleteAudit: (auditId: string) => deleteMutation.mutate(auditId),
    largeCrawlPages,
    outOfCredits,
    cancelLargeCrawl: () => setLargeCrawlPages(null),
    confirmLargeCrawl: () => {
      setLargeCrawlPages(null);
      largeCrawlConfirmed.current = true;
      void fields.launchForm.handleSubmit();
    },
  };
}

export function useAuditFields(
  projectId: string,
  isFreePlan: boolean,
  defaultValues: LaunchFormValues,
  submit: (value: LaunchFormValues, maxPages: number) => Promise<string | void>,
) {
  const capabilitiesQuery = useAuditCapabilities(projectId);
  const maxPagesLimit = getMaxPagesLimit(isFreePlan);
  const userPickedScope = useRef(false);

  const launchForm = useForm({
    defaultValues,
    validators: {
      onChange: ({ formApi, value }) =>
        getLaunchValidationErrors(value, {
          url: shouldValidateFieldOnChange(formApi, "url"),
          scope: formApi.state.submissionAttempts > 0,
          excludePaths: shouldValidateFieldOnChange(
            formApi,
            "excludePathsInput",
          ),
        }),
      onSubmit: ({ value }) =>
        getLaunchValidationErrors(value, {
          url: true,
          scope: true,
          excludePaths: true,
        }),
    },
    onSubmit: async ({ formApi, value }) => {
      const pages = commitMaxPagesInput(formApi, maxPagesLimit);
      formApi.setErrorMap({ onSubmit: undefined });
      const message = await submit(value, pages);
      if (message)
        formApi.setErrorMap({
          onSubmit: createFormValidationErrors({ form: message }),
        });
    },
  });
  return {
    launchForm,
    maxPagesLimit,
    canRenderJavaScript: capabilitiesQuery.data?.canRenderJavaScript,
    syncScopeForUrl: (nextUrl: string) => {
      // An explicit pick sticks even when it stops fitting the input (e.g.
      // Subfolder after the path is deleted) — submit validation explains
      // instead of the select silently changing under the user.
      if (userPickedScope.current) return;
      const nextScope = defaultAuditCrawlScope(nextUrl);
      if (nextScope !== launchForm.getFieldValue("scope")) {
        launchForm.setFieldValue("scope", nextScope);
      }
    },
    setScope: (nextScope: AuditCrawlScope) => {
      userPickedScope.current = true;
      launchForm.setFieldValue("scope", nextScope);
      if (launchForm.state.errorMap.onSubmit) {
        launchForm.setErrorMap({ onSubmit: undefined });
      }
      // Changing scope can resolve a submit-time subfolder error on `url`
      // without editing `url` itself; clear the stale submit error so the
      // change validator's current result takes effect immediately.
      if (launchForm.getFieldMeta("url")?.errorMap.onSubmit) {
        launchForm.setFieldMeta("url", (prev) => ({
          ...prev,
          errorMap: { ...prev.errorMap, onSubmit: undefined },
        }));
      }
    },
    commitMaxPagesInput: () => commitMaxPagesInput(launchForm, maxPagesLimit),
  };
}

function useLaunchMutations({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  // Invalidate rather than refetch: starting an audit navigates away from the
  // list, so the stale mark is what makes it reload when the user comes back.
  const invalidateHistory = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["audit-history", projectId] }),
      queryClient.invalidateQueries({
        queryKey: ["audit-schedule", projectId],
      }),
    ]);

  const startMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: (data: {
      projectId: string;
      startUrl: string;
      scope: AuditCrawlScope;
      maxPages: number;
      lighthouseStrategy: "auto" | "none";
      renderJavaScript: boolean;
      excludePaths: string[];
    }) => startAudit({ data }),
    onSettled: () => {
      void invalidateHistory();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (auditId: string) =>
      deleteAudit({ data: { projectId, auditId } }),
    onSuccess: () => {
      void invalidateHistory();
      toast.success("Audit deleted");
    },
  });

  return { startMutation, deleteMutation };
}

function commitMaxPagesInput(
  launchForm: {
    state: { values: { maxPagesInput: string } };
    setFieldValue: (field: "maxPagesInput", value: string) => void;
  },
  maxPagesLimit: number,
) {
  const safeValue = clampMaxPagesInput(
    launchForm.state.values.maxPagesInput,
    maxPagesLimit,
  );
  launchForm.setFieldValue("maxPagesInput", String(safeValue));
  return safeValue;
}
