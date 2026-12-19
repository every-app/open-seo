// Plain SVG charts and textures for the Wrapped slides. Everything is vector
// shapes with flat fills and strokes, no filters or masks, so a slide saved
// as a PNG draws exactly what the screen shows.

type Point = [number, number];

/** A smooth line through the points that never overshoots them
 *  (monotone cubic, Fritsch–Carlson), as one cubic segment per gap. */
function monotoneSegments(points: Point[]): string[] {
  const n = points.length;
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1][0] - points[i][0];
    slopes.push(dx === 0 ? 0 : (points[i + 1][1] - points[i][1]) / dx);
  }
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === n - 1) return slopes[n - 2];
    return slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  });
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / slopes[i];
    const b = tangents[i + 1] / slopes[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      tangents[i] = t * a * slopes[i];
      tangents[i + 1] = t * b * slopes[i];
    }
  }
  return points.slice(1).map(([x1, y1], i) => {
    const [x0, y0] = points[i];
    const dx = (x1 - x0) / 3;
    return `C${x0 + dx},${y0 + tangents[i] * dx} ${x1 - dx},${y1 - tangents[i + 1] * dx} ${x1},${y1}`;
  });
}

/** The monotone curve through `points[from..to]` as an SVG path. Pieces of
 *  one curve cut this way join without a kink. */
function monotonePath(points: Point[], from = 0, to = points.length - 1) {
  const [x, y] = points[from];
  return `M${x},${y}${monotoneSegments(points).slice(from, to).join("")}`;
}

/** Values spread across `width`, scaled so the largest reaches the top. */
function fit(
  values: number[],
  box: { x: number; y: number; width: number; height: number },
  floor = 0,
): Point[] {
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? box.width / (values.length - 1) : 0;
  return values.map((value, i) => [
    box.x + i * step,
    box.y + box.height - ((value - floor) / (max - floor || 1)) * box.height,
  ]);
}

// A small seeded generator, so a slide's contours are the same every render.
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function closedCurve(points: Point[]): string {
  const n = points.length;
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    d += `C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return `${d}Z`;
}

/** Topographic contour rings around a summit, like a hill on a survey map. */
export function Contours({
  seed,
  cx,
  cy,
  rings = 11,
}: {
  seed: number;
  cx: number;
  cy: number;
  rings?: number;
}) {
  const next = random(seed);
  const waves = [2, 3, 5].map((m) => ({
    m,
    amp: 0.05 + next() * 0.09,
    phase: next() * Math.PI * 2,
  }));
  const paths: string[] = [];
  for (let ring = 0; ring < rings; ring++) {
    const radius = 26 + ring * 34 + next() * 6;
    const points: Point[] = [];
    for (let j = 0; j < 40; j++) {
      const angle = (j / 40) * Math.PI * 2;
      const wobble = waves.reduce(
        (sum, wave) =>
          sum + wave.amp * Math.sin(wave.m * angle + wave.phase + ring * 0.22),
        1,
      );
      points.push([
        cx + Math.cos(angle) * radius * wobble * 1.12,
        cy + Math.sin(angle) * radius * wobble * 0.86,
      ]);
    }
    paths.push(closedCurve(points));
  }
  return (
    <svg
      className="wr-bg"
      viewBox="0 0 540 675"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
    >
      {paths.map((d, ring) => (
        <path
          // Rings never reorder.
          key={ring}
          d={d}
          className={ring % 5 === 4 ? "wr-contour wr-index" : "wr-contour"}
        />
      ))}
    </svg>
  );
}

// Where the intro's terrain stops: the slide's footer rule, on the 540 × 675
// grid, so the footer sits on the sheet's own colour.
const GROUND = 608;

// Jagged far ranges behind the data, the same for a given seed.
function range(seed: number, base: number, height: number, step: number) {
  const next = random(seed);
  const points: Point[] = [];
  for (let x = -step; x <= 540 + step; x += step * (0.6 + next() * 0.8)) {
    points.push([x, base - next() ** 1.6 * height]);
  }
  return `M${points.map((point) => point.join(",")).join("L")}L560,${GROUND}L-20,${GROUND}Z`;
}

/** The period as terrain at the slide's foot: far ranges for depth, then a
 *  ridge drawn from the series. `split` marks where the period starts. */
export function Ridge({
  values,
  split,
  seed,
}: {
  values: number[];
  split?: number;
  seed: number;
}) {
  if (values.length < 2) return null;
  const box = { x: 0, y: 400, width: 540, height: 210 };
  const front = fit(values, box);
  const at =
    split !== undefined && split > 0 && split < values.length - 1 ? split : 0;
  const [splitX, splitY] = front[at];
  return (
    <svg
      className="wr-ridge"
      viewBox="0 0 540 675"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden
    >
      <path d={range(seed, 470, 170, 46)} className="wr-ridge-far" />
      <path d={range(seed + 1, 540, 150, 34)} className="wr-ridge-back" />
      {at > 0 ? (
        <>
          <path
            d={`${monotonePath(front, 0, at)}L${splitX},${GROUND}L0,${GROUND}Z`}
            className="wr-ridge-before"
          />
          <path
            d={monotonePath(front, 0, at)}
            className="wr-ridge-line wr-ridge-line-before"
          />
        </>
      ) : null}
      <path
        d={`${monotonePath(front, at)}L540,${GROUND}L${splitX},${GROUND}Z`}
        className="wr-ridge-front"
      />
      <path d={monotonePath(front, at)} className="wr-ridge-line" />
      {at > 0 ? (
        <line
          x1={splitX}
          x2={splitX}
          y1={Math.min(splitY, box.y) - 30}
          y2={GROUND}
          className="wr-ridge-split"
        />
      ) : null}
    </svg>
  );
}

/** Weekly bars: the baseline's weeks faint, the period's in the accent, the
 *  best week marked. */
export function WeekBars({
  before,
  after,
  height,
}: {
  before: number[];
  after: number[];
  height: number;
}) {
  const all = [...before, ...after];
  const max = Math.max(...all, 1);
  const width = 460;
  const gap = all.length > 40 ? 2 : 3;
  const bar = (width - gap * (all.length - 1)) / all.length;
  const peak = after.indexOf(Math.max(...after)) + before.length;
  return (
    <svg className="wr-chart" viewBox={`0 0 ${width} ${height}`} aria-hidden>
      {all.map((value, i) => {
        const h = Math.max((value / max) * (height - 4), 2);
        return (
          <rect
            // Weeks never reorder.
            key={i}
            x={i * (bar + gap)}
            y={height - h}
            width={bar}
            height={h}
            rx={Math.min(bar / 2, 2.5)}
            className={
              i === peak
                ? "wr-bar wr-bar-peak"
                : i < before.length
                  ? "wr-bar wr-bar-before"
                  : "wr-bar"
            }
          />
        );
      })}
      {before.length > 0 ? (
        <line
          x1={before.length * (bar + gap) - gap / 2}
          x2={before.length * (bar + gap) - gap / 2}
          y1={0}
          y2={height}
          className="wr-split"
        />
      ) : null}
    </svg>
  );
}

/** A filled trend curve. With `split`, the part before it is grey. */
export function AreaTrend({
  values,
  split = 0,
  height = 150,
  zoom = false,
}: {
  values: number[];
  split?: number;
  height?: number;
  /** Start the scale near the lowest value, to show the shape of a series
   *  that never nears zero. */
  zoom?: boolean;
}) {
  if (values.length < 2) return null;
  const width = 460;
  const points = fit(
    values,
    { x: 0, y: 6, width, height: height - 8 },
    zoom ? Math.min(...values) * 0.8 : 0,
  );
  const at = split > 0 && split < values.length - 1 ? split : 0;
  const splitX = points[at][0];
  return (
    <svg className="wr-chart" viewBox={`0 0 ${width} ${height}`} aria-hidden>
      {at > 0 ? (
        <>
          <path
            d={`${monotonePath(points, 0, at)}L${splitX},${height}L0,${height}Z`}
            className="wr-area wr-area-before"
          />
          <path
            d={monotonePath(points, 0, at)}
            className="wr-line wr-line-before"
          />
        </>
      ) : null}
      <path
        d={`${monotonePath(points, at)}L${width},${height}L${splitX},${height}Z`}
        className="wr-area"
      />
      <path d={monotonePath(points, at)} className="wr-line" />
      {at > 0 ? (
        <line x1={splitX} x2={splitX} y1={0} y2={height} className="wr-split" />
      ) : null}
      <circle
        cx={points[points.length - 1][0] - 4}
        cy={points[points.length - 1][1]}
        r={5}
        className="wr-dot"
      />
    </svg>
  );
}

/** A tiny line for a summary tile. It stretches to the tile's width, with
 *  strokes that keep their weight. */
export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const points = fit(
    values,
    { x: 2, y: 4, width: 196, height: 44 },
    Math.min(...values) * 0.6,
  );
  return (
    <svg
      className="wr-spark"
      viewBox="0 0 200 52"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path d={`${monotonePath(points)}L198,52L2,52Z`} className="wr-area" />
      <path
        d={monotonePath(points)}
        className="wr-line"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

// Positions on the rank track: #1 at the left, past #20 (or not found) at
// the right edge.
const TRACK_DEPTH = 21;

/** Where a position sits on a rank track `width` wide. */
function trackX(position: number | null, width: number) {
  const place = position === null ? TRACK_DEPTH : Math.min(position, 21);
  return ((place - 1) / (TRACK_DEPTH - 1)) * width;
}

/** A keyword's climb on a #1–#20 track: hollow where it started, solid where
 *  it is now. */
export function ClimbTrack({
  from,
  to,
  width,
}: {
  from: number | null;
  to: number | null;
  /** In slide units; the track draws at this size. */
  width: number;
}) {
  const x0 = trackX(from, width - 12) + 6;
  const x1 = trackX(to, width - 12) + 6;
  return (
    <svg className="wr-track" viewBox={`0 0 ${width} 16`} aria-hidden>
      <line x1={6} x2={width - 6} y1={8} y2={8} className="wr-track-rail" />
      <line
        x1={trackX(10, width - 12) + 6}
        x2={trackX(10, width - 12) + 6}
        y1={3}
        y2={13}
        className="wr-track-tick"
      />
      <line x1={x0} x2={x1} y1={8} y2={8} className="wr-track-move" />
      <circle cx={x0} cy={8} r={4.5} className="wr-track-from" />
      <circle cx={x1} cy={8} r={5.5} className="wr-track-to" />
    </svg>
  );
}

/** Actions per day as a calendar, a column per week. */
export function ActivityCalendar({
  days,
  startDate,
  length,
}: {
  days: Record<string, number>;
  startDate: string;
  length: number;
}) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const firstWeekday = new Date(start).getUTCDay();
  const columns = Math.ceil((firstWeekday + length) / 7);
  const cell = Math.min(14, (460 - (columns - 1) * 3) / columns);
  const pitch = cell + 3;
  const counts = Array.from({ length }, (_, i) => {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    return days[date] ?? 0;
  });
  const max = Math.max(...counts, 1);
  return (
    <svg
      className="wr-chart"
      viewBox={`0 0 ${columns * pitch - 3} ${7 * pitch - 3}`}
      aria-hidden
    >
      {counts.map((count, i) => {
        const slot = firstWeekday + i;
        const level = count === 0 ? 0 : Math.ceil((count / max) * 4);
        return (
          <rect
            // Days never reorder.
            key={i}
            x={Math.floor(slot / 7) * pitch}
            y={(slot % 7) * pitch}
            width={cell}
            height={cell}
            rx={cell * 0.22}
            className={`wr-cell wr-cell-${level}`}
          />
        );
      })}
    </svg>
  );
}
