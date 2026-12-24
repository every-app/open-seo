import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { WarningIcon } from "@phosphor-icons/react";
import { useAppForm } from "@/client/components/form/useAppForm";
import { cleanKeywords } from "@/client/components/KeywordFields";
import { GlassDialog, Spinner } from "@/client/components/optic";
import {
  localScheduleTimeFrom,
  randomScheduleDate,
  withBrowserTimeZone,
} from "@/client/features/rank-tracking/scheduleTime";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  MAX_LOCAL_KEYWORD_LENGTH,
  MAX_LOCAL_KEYWORDS,
} from "@/types/schemas/local-seo";
import { createLocalTracker } from "@/serverFunctions/local-seo";
import type { LocalScheduleInterval } from "@/shared/local-seo";
import {
  AreaPicker,
  CenterField,
  GridNameField,
  KeywordList,
} from "./LocalFields";
import type { Listing } from "./LocalListingChoices";
import { ListingLookup } from "./LocalListingLookup";
import { plural } from "./LocalParts";
import {
  LocalScheduleField,
  scheduledEstimateNote,
} from "./LocalConfigureDialog";
import { LOCAL_AREAS, type LocalArea } from "./localAreas";

export function LocalTrackerDialog({
  projectId,
  onClose,
  onCreated,
}: {
  projectId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [listing, setListing] = useState<Listing | null>(null);
  return listing ? (
    <TrackerSettings
      projectId={projectId}
      listing={listing}
      onClose={onClose}
      onCreated={onCreated}
    />
  ) : (
    <ListingLookup
      projectId={projectId}
      onClose={onClose}
      onSelect={setListing}
    />
  );
}

function TrackerSettings({
  projectId,
  listing,
  onClose,
  onCreated,
}: {
  projectId: string;
  listing: Listing;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { business, suggestedKeywords } = listing;
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (input: Parameters<typeof createLocalTracker>[0]["data"]) =>
      createLocalTracker({ data: input }),
    // The error shows inside the dialog.
    meta: { errorToast: false },
    onSuccess: (tracker) => {
      void queryClient.invalidateQueries({ queryKey: ["localSeo", projectId] });
      onCreated(tracker.id);
    },
  });
  const [showTime, setShowTime] = useState(false);
  const [defaultScheduleTime] = useState(() =>
    localScheduleTimeFrom(randomScheduleDate()),
  );
  const form = useAppForm({
    defaultValues: {
      gridName: "",
      keywords: suggestedKeywords.length ? suggestedKeywords : [""],
      area: "town" as LocalArea,
      center: { latitude: business.latitude, longitude: business.longitude },
      schedule: "manual" as LocalScheduleInterval,
      scheduleTime: defaultScheduleTime,
    },
    onSubmit: async ({ value }) => {
      const area = LOCAL_AREAS[value.area];
      await create
        .mutateAsync({
          projectId,
          // The tracker's coordinates are the grid's center.
          business: { ...business, ...value.center },
          gridName: value.gridName,
          keywords: cleanKeywords(value.keywords),
          gridSize: area.gridSize,
          spacingKm: area.spacingKm,
          scheduleInterval: value.schedule,
          scheduleTime:
            value.schedule !== "manual"
              ? withBrowserTimeZone(value.scheduleTime)
              : undefined,
        })
        .catch(() => undefined);
    },
  });
  return (
    <GlassDialog
      className="o-area-local-seo"
      size="wide"
      title="Set up tracking"
      description={
        <>
          <b className="o-ls-biz-name">{business.title}</b>
          {business.address ? ` · ${business.address}` : null}
        </>
      }
      onClose={onClose}
      busy={create.isPending}
      note={
        <form.Subscribe
          selector={(state) => ({
            keywords: cleanKeywords(state.values.keywords).length,
            points: LOCAL_AREAS[state.values.area].gridSize ** 2,
            schedule: state.values.schedule,
          })}
        >
          {({ keywords, points, schedule }) =>
            keywords
              ? schedule !== "manual"
                ? scheduledEstimateNote(schedule, keywords * points)
                : `Each check runs ${plural(keywords, "keyword")} × ${points} points = ${plural(keywords * points, "search", "searches")}.`
              : "Add keywords now or later. Nothing is checked until you run a check."
          }
        </form.Subscribe>
      }
      actions={
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={create.isPending}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="local-tracker-settings"
            className="o-btn o-btn-primary"
            disabled={create.isPending}
          >
            {create.isPending ? <Spinner size="xs" /> : null}
            Save business
          </button>
        </>
      }
    >
      <form.AppForm>
        <form.Form id="local-tracker-settings" className="o-ls-setup">
          <div className="o-ls-setup-col">
            <form.Field name="keywords">
              {(field) => (
                <KeywordList
                  label="Keywords to track"
                  placeholder="e.g. pizza delivery"
                  description="The searches customers use to find this business."
                  max={MAX_LOCAL_KEYWORDS}
                  maxLength={MAX_LOCAL_KEYWORD_LENGTH}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
            <form.Subscribe
              selector={(state) => ({
                schedule: state.values.schedule,
                scheduleTime: state.values.scheduleTime,
              })}
            >
              {({ schedule, scheduleTime }) => (
                <LocalScheduleField
                  schedule={schedule}
                  onSchedule={(next) => form.setFieldValue("schedule", next)}
                  time={scheduleTime}
                  onTime={(next) => form.setFieldValue("scheduleTime", next)}
                  showTime={showTime}
                  onShowTime={() => setShowTime(true)}
                />
              )}
            </form.Subscribe>
          </div>
          <div className="o-ls-setup-col">
            <form.Field name="gridName">
              {(field) => (
                <GridNameField
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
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
                      grid={LOCAL_AREAS[area]}
                      onChange={field.handleChange}
                      note={
                        business.address
                          ? undefined
                          : "This listing has no public address, so Google's location for it may differ."
                      }
                    />
                  )}
                </form.Field>
              )}
            </form.Subscribe>
          </div>
        </form.Form>
      </form.AppForm>
      {create.isError ? (
        <p className="o-error-strip o-ls-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>
            {getStandardErrorMessage(
              create.error,
              "Could not save this business.",
            )}
          </span>
        </p>
      ) : null}
    </GlassDialog>
  );
}
