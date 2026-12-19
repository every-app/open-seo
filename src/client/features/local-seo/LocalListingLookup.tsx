import { lazy, Suspense, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { z } from "zod";
import { revalidateLogic } from "@tanstack/react-form";
import {
  ArrowLeftIcon,
  MagnifyingGlassMinusIcon,
  StorefrontIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { useAppForm } from "@/client/components/form/useAppForm";
import { GlassDialog, Spinner } from "@/client/components/optic";
import { usePrewarmSerpLocations } from "@/client/components/usePrewarmSerpLocations";
import { useProjectMarket } from "@/client/features/projects/useProjectMarket";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { lookupLocalBusiness } from "@/serverFunctions/local-seo";
import {
  getIsoCountryCode,
  LOCATION_OPTIONS,
} from "@/shared/keyword-locations";
import { CityField, FieldBlock } from "./LocalFields";
import { LocalListingChoices, type Listing } from "./LocalListingChoices";

const ListingMap = lazy(() => import("./LocalListingMap"));

export function ListingLookup({
  projectId,
  onClose,
  onSelect,
}: {
  projectId: string;
  onClose: () => void;
  onSelect: (listing: Listing) => void;
}) {
  const market = useProjectMarket(projectId);
  const countryCode = market ? getIsoCountryCode(market.locationCode) : "us";
  // The city search only covers the project's country, so say which one.
  const countryLabel = LOCATION_OPTIONS.find(
    (option) => option.code === market?.locationCode,
  )?.label;
  usePrewarmSerpLocations(countryCode, Boolean(market));
  const [selected, setSelected] = useState(0);
  const lookup = useMutation({
    mutationFn: (data: { query: string; locationName: string }) =>
      lookupLocalBusiness({ data: { projectId, ...data } }),
    // The error shows inside the dialog.
    meta: { errorToast: false },
    // A single match needs no picking, so setup opens straight away.
    onSuccess: (found) => {
      setSelected(0);
      if (found.length === 1) onSelect(found[0]);
    },
  });
  const form = useAppForm({
    defaultValues: { query: "", locationName: "" },
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: z.object({
        query: z.string().trim().min(2, "Enter the business name.").max(200),
        locationName: z.string().min(1, "Pick the city the business is in."),
      }),
    },
    onSubmit: async ({ value }) => {
      await lookup.mutateAsync(value).catch(() => undefined);
    },
  });
  const listings = lookup.data && lookup.data.length > 1 ? lookup.data : null;

  if (listings)
    return (
      <GlassDialog
        className="o-area-local-seo"
        size="wide"
        title="Which listing is yours?"
        description={`${listings.length} Google Maps listings match.`}
        onClose={onClose}
        actions={
          <>
            <button
              type="button"
              className="o-btn o-btn-quiet"
              onClick={() => lookup.reset()}
            >
              <ArrowLeftIcon aria-hidden />
              Search again
            </button>
            <button
              type="button"
              className="o-btn o-btn-primary"
              onClick={() => onSelect(listings[selected])}
            >
              Use this listing
            </button>
          </>
        }
      >
        <div className="o-ls-pick">
          <LocalListingChoices
            listings={listings}
            selected={selected}
            onSelectedChange={setSelected}
          />
          <div className="o-ls-well o-ls-well-pick">
            <Suspense fallback={null}>
              <ListingMap
                projectId={projectId}
                listings={listings}
                selected={selected}
                onSelectedChange={setSelected}
              />
            </Suspense>
          </div>
        </div>
      </GlassDialog>
    );

  return (
    <GlassDialog
      className="o-area-local-seo"
      title="Add a business"
      onClose={onClose}
      note={
        lookup.isPending
          ? "Searching Google Maps. This usually takes a few seconds."
          : undefined
      }
      actions={
        <>
          <button type="button" className="o-btn o-btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="local-business-lookup"
            className="o-btn o-btn-primary"
            disabled={lookup.isPending}
          >
            {lookup.isPending ? <Spinner size="xs" /> : null}
            Find listing
          </button>
        </>
      }
    >
      <form.AppForm>
        <form.Form id="local-business-lookup" className="o-ls-form">
          <form.Field name="query">
            {(field) => {
              const error = field.state.meta.errors[0]?.message;
              return (
                <FieldBlock
                  label="Business name"
                  htmlFor="local-business-name"
                  error={error}
                >
                  <div
                    className="o-field"
                    data-invalid={error ? "" : undefined}
                  >
                    <StorefrontIcon aria-hidden />
                    <input
                      id="local-business-name"
                      autoFocus
                      autoComplete="off"
                      placeholder="e.g. Joe's Pizza"
                      value={field.state.value}
                      aria-invalid={Boolean(error)}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                    />
                  </div>
                </FieldBlock>
              );
            }}
          </form.Field>
          <form.Field name="locationName">
            {(field) => (
              <CityField
                value={field.state.value || undefined}
                onChange={(next) => field.handleChange(next ?? "")}
                countryCode={countryCode}
                description={
                  countryLabel ? (
                    <>
                      Cities in {countryLabel}, this project's country.{" "}
                      <Link
                        to="/p/$projectId/settings"
                        params={{ projectId }}
                        className="o-ls-link"
                      >
                        Change
                      </Link>
                    </>
                  ) : undefined
                }
                error={field.state.meta.errors[0]?.message}
              />
            )}
          </form.Field>
        </form.Form>
      </form.AppForm>
      {lookup.isError ? (
        <p className="o-error-strip o-ls-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>
            <b>Couldn't look up this business.</b>{" "}
            {getStandardErrorMessage(
              lookup.error,
              "Please try again in a moment.",
            )}
          </span>
        </p>
      ) : null}
      {lookup.isSuccess && lookup.data.length === 0 ? (
        <p className="o-notice o-ls-strip">
          <MagnifyingGlassMinusIcon aria-hidden />
          <span>
            No Google Maps listing found. Check that the name matches the
            listing and the city is right.
          </span>
        </p>
      ) : null}
    </GlassDialog>
  );
}
