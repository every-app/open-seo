import { useEffect, useRef } from "react";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { StarIcon } from "@phosphor-icons/react";
import { fmtInt } from "@/client/components/optic";
import type { lookupLocalBusiness } from "@/serverFunctions/local-seo";

export type Listing = Awaited<ReturnType<typeof lookupLocalBusiness>>[number];

/** The Google Maps listings a lookup found, numbered like their map pins, to
 *  pick the user's own branch of a chain. */
export function LocalListingChoices({
  listings,
  selected,
  onSelectedChange,
}: {
  listings: Listing[];
  selected: number;
  onSelectedChange: (index: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // A pin picked on the map brings its listing into view.
  useEffect(() => {
    list.current
      ?.querySelector(`[data-index="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <RadioGroup
      ref={list}
      aria-label="Google Maps listings"
      value={selected}
      onValueChange={(value) => onSelectedChange(Number(value))}
      className="o-ls-listings"
    >
      {listings.map((listing, index) => (
        <Radio.Root
          key={listing.business.cid ?? listing.business.placeId ?? index}
          value={index}
          data-index={index}
          className="o-ls-listing"
        >
          <span className="o-ls-listing-n" aria-hidden>
            {index + 1}
          </span>
          <span className="o-ls-listing-main">
            <b>{listing.business.title}</b>
            <small>{listing.business.address ?? "No public address"}</small>
            {listing.rating != null || listing.category ? (
              <small className="o-ls-listing-meta">
                {listing.rating != null ? (
                  <span className="o-ls-rating-inline">
                    <StarIcon aria-hidden />
                    {listing.rating.toFixed(1)}
                    <span>({fmtInt(listing.reviews ?? 0)})</span>
                  </span>
                ) : null}
                {listing.category ? <span>{listing.category}</span> : null}
              </small>
            ) : null}
          </span>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
