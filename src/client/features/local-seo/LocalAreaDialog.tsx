import { useMutation, useQueryClient } from "@tanstack/react-query";
import { WarningIcon } from "@phosphor-icons/react";
import { useAppForm } from "@/client/components/form/useAppForm";
import { GlassDialog, Spinner } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { updateLocalSettings } from "@/serverFunctions/local-seo";
import type { LocalScheduleInterval } from "@/shared/local-seo";
import { localGridSizeSchema } from "@/types/schemas/local-seo";
import { AreaPicker, CenterField } from "./LocalFields";
import { plural } from "./LocalParts";
import { scheduledEstimateNote } from "./LocalConfigureDialog";
import { LOCAL_AREAS, localAreaOf, type LocalArea } from "./localAreas";

export function LocalAreaDialog({
  projectId,
  tracker,
  keywordCount,
  checkActive,
  onClose,
}: {
  projectId: string;
  tracker: {
    id: string;
    gridSize: number;
    spacingKm: number;
    latitude: number;
    longitude: number;
    scheduleInterval: LocalScheduleInterval;
  };
  keywordCount: number;
  checkActive: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const current = {
    area: localAreaOf(tracker),
    center: { latitude: tracker.latitude, longitude: tracker.longitude },
  };
  // Keep a custom grid's dimensions when only its center moves.
  const gridFor = (area: LocalArea | null) =>
    area ? LOCAL_AREAS[area] : tracker;
  const save = useMutation({
    mutationFn: ({ area, center }: typeof current) => {
      const grid = gridFor(area);
      return updateLocalSettings({
        data: {
          projectId,
          trackerId: tracker.id,
          area: {
            gridSize: localGridSizeSchema.parse(grid.gridSize),
            spacingKm: grid.spacingKm,
            ...center,
          },
        },
      });
    },
    // The error shows inside the dialog.
    meta: { errorToast: false },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["localSeo", projectId],
      });
      onClose();
    },
  });
  const form = useAppForm({
    defaultValues: current,
    onSubmit: async ({ value }) => {
      if (!checkActive) await save.mutateAsync(value).catch(() => undefined);
    },
  });
  return (
    <GlassDialog
      className="o-area-local-seo"
      title="Change area"
      description="New checks search this area. Earlier results keep the points they searched."
      onClose={onClose}
      busy={save.isPending}
      note={
        <form.Subscribe selector={(state) => state.values.area}>
          {(area) => {
            if (checkActive)
              return "Wait for the current check to finish before saving your area changes.";
            if (!keywordCount) return null;
            const searches = keywordCount * gridFor(area).gridSize ** 2;
            return tracker.scheduleInterval !== "manual"
              ? scheduledEstimateNote(tracker.scheduleInterval, searches)
              : `Each check: ${plural(searches, "search", "searches")}.`;
          }}
        </form.Subscribe>
      }
      actions={
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={save.isPending}
            onClick={onClose}
          >
            Cancel
          </button>
          <form.Subscribe selector={(state) => state.isDefaultValue}>
            {(unchanged) => (
              <button
                type="submit"
                form="local-area"
                className="o-btn o-btn-primary"
                disabled={unchanged || checkActive || save.isPending}
              >
                {save.isPending ? <Spinner size="xs" /> : null}
                Save area
              </button>
            )}
          </form.Subscribe>
        </>
      }
    >
      <form.AppForm>
        <form.Form id="local-area" className="o-ls-form">
          <form.Field name="area">
            {(field) => (
              <AreaPicker
                value={field.state.value}
                onChange={field.handleChange}
              />
            )}
          </form.Field>
          <form.Subscribe selector={(state) => state.values.area}>
            {(area) => (
              <form.Field name="center">
                {(field) => (
                  <CenterField
                    projectId={projectId}
                    center={field.state.value}
                    grid={gridFor(area)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>
            )}
          </form.Subscribe>
        </form.Form>
      </form.AppForm>
      {save.isError ? (
        <p className="o-error-strip o-ls-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>
            {getStandardErrorMessage(save.error, "Could not save this area.")}
          </span>
        </p>
      ) : null}
    </GlassDialog>
  );
}
