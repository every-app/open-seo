import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StarIcon } from "@phosphor-icons/react";
import type { getLocalScan } from "@/serverFunctions/local-seo";
import { fmtInt } from "@/client/components/optic";
import { type DistanceUnit, formatDistance } from "@/shared/distance-unit";
import {
  LOCAL_RANK_DEPTH,
  LocalPointStatus,
  localPointOffsetKm,
} from "@/shared/local-seo";
import type { LocalGridDisplayPoint } from "./LocalRankGrid";
import { useDistanceUnit } from "./useDistanceUnit";

type PointResult = Awaited<ReturnType<typeof getLocalScan>>["results"][number];

/**
 * Who Google Maps listed at the picked point, in order, with this business on
 * a glass strip. The list ends by saying where the business was, when it
 * isn't in it.
 */
export function LocalPointResults({
  point,
  results,
  cid,
  placeId,
  center,
  businessTitle,
}: {
  point: LocalGridDisplayPoint;
  results: PointResult[];
  cid: string | null;
  placeId: string | null;
  /** The center of this check's grid. The tracker's center can move later. */
  center: { latitude: number; longitude: number };
  businessTitle: string;
}) {
  const unit = useDistanceUnit();
  // Fade the last row while more of the list is below, so it reads as
  // scrollable, like Keyword Research's top results.
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const syncMore = useCallback(() => {
    const el = scroller.current;
    setMore(el ? el.scrollTop + el.clientHeight < el.scrollHeight - 2 : false);
  }, []);
  useEffect(() => {
    const el = scroller.current;
    syncMore();
    if (!el) return;
    const resize = new ResizeObserver(syncMore);
    resize.observe(el);
    return () => resize.disconnect();
  }, [syncMore, point.id, results.length]);
  const isOwn = (result: PointResult) =>
    (cid != null && result.cid === cid) ||
    (placeId != null && result.placeId === placeId);
  const ownListed = results.some(isOwn);
  return (
    <PointColumn hint={searchedFrom(point, center, unit)}>
      {point.status === LocalPointStatus.Pending ? (
        <PointMessage title="Not searched yet">
          Who Google Maps lists from this point appears here when its search
          finishes.
        </PointMessage>
      ) : point.status === LocalPointStatus.Failed ? (
        <PointMessage title="This search failed">
          No ranking was saved for this point.
        </PointMessage>
      ) : results.length === 0 ? (
        <PointMessage title="No businesses listed here" />
      ) : (
        <div
          ref={scroller}
          className="o-ls-results-scroll"
          data-more={more ? "" : undefined}
          onScroll={syncMore}
        >
          <ol className="o-ls-results" aria-label="Google Maps results">
            {results.map((result) => {
              const own = isOwn(result);
              return (
                <li
                  key={result.id}
                  className="o-ls-result"
                  aria-current={own ? "true" : undefined}
                >
                  {own ? <i className="o-ls-lens" aria-hidden /> : null}
                  <span className="o-ls-pos o-tnum">{result.rank}</span>
                  <span className="o-ls-result-main">
                    <b title={result.title}>{result.title}</b>
                    {result.address ? (
                      <small title={result.address}>{result.address}</small>
                    ) : null}
                  </span>
                  <Rating rating={result.rating} reviews={result.reviews} />
                </li>
              );
            })}
          </ol>
          {ownListed ? null : (
            <p className="o-ls-results-end">
              <b>{businessTitle}</b>{" "}
              {results.length >= LOCAL_RANK_DEPTH
                ? `isn't in the top ${LOCAL_RANK_DEPTH} here.`
                : `isn't among the ${results.length} listings returned here.`}
            </p>
          )}
        </div>
      )}
    </PointColumn>
  );
}

/** The column's frame, for every state including "nothing checked yet". */
export function PointColumn({
  hint,
  children,
}: {
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className="o-serp o-ls-point" aria-labelledby="ls-point-title">
      <div className="o-sub-head">
        <h3 className="o-sub-title" id="ls-point-title">
          Results here
          {hint ? <span className="o-hint">{hint}</span> : null}
        </h3>
      </div>
      {children}
    </aside>
  );
}

export function PointMessage({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="o-ls-point-msg">
      <h4>{title}</h4>
      {children ? <p>{children}</p> : null}
      {actions ? <div className="o-ls-point-actions">{actions}</div> : null}
    </div>
  );
}

/** The list's shape while a check's results load. */
export function PointGhostRows() {
  return (
    <div className="o-ls-results-scroll" aria-hidden>
      {[62, 48, 70, 40, 56, 66, 52].map((width, index) => (
        <div key={index} className="o-ls-result">
          <span
            className="o-ghost"
            style={{ width: 10, height: 8, marginLeft: "auto" }}
          />
          <span className="o-ls-result-main">
            <span
              className="o-ghost"
              style={{ width: `${width}%`, height: 10 }}
            />
            <span
              className="o-ghost"
              style={{ width: `${width + 20}%`, height: 8, marginTop: 8 }}
            />
          </span>
          <span className="o-ghost" style={{ width: 28, height: 10 }} />
        </div>
      ))}
    </div>
  );
}

function Rating({
  rating,
  reviews,
}: {
  rating: number | null;
  reviews: number | null;
}) {
  if (rating == null) return <span className="o-ls-rating o-nil">–</span>;
  return (
    <span
      className="o-ls-rating"
      title={`Rated ${rating} from ${fmtInt(reviews ?? 0)} reviews`}
    >
      <StarIcon aria-hidden />
      <b className="o-tnum">{rating.toFixed(1)}</b>
      <small className="o-tnum">{fmtInt(reviews ?? 0)}</small>
    </span>
  );
}

/** Where a point's search ran, e.g. "2 km north, 2 km west". */
function searchedFrom(
  point: LocalGridDisplayPoint,
  center: { latitude: number; longitude: number },
  unit: DistanceUnit,
) {
  const { north, east } = localPointOffsetKm(center, point);
  const parts = [
    north &&
      `${formatDistance(Math.abs(north), unit)} ${north > 0 ? "north" : "south"}`,
    east &&
      `${formatDistance(Math.abs(east), unit)} ${east > 0 ? "east" : "west"}`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "At the center";
}
