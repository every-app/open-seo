/**
 * Refraction for Optic glass. Each element marked `data-glass="<preset>"` gets
 * an SVG displacement map drawn for its exact size: a rounded-rect bezel whose
 * slope bends the backdrop inward like the thick edge of real glass. R, G and B
 * shift by slightly different amounts for a trace of dispersion. The map's blue
 * channel marks the flat face, which can be frosted and tinted so text reads on
 * a calm surface. Depth stays under a third of the bezel, so nothing folds into
 * mirrored, garbled text.
 *
 * Only Chromium applies an SVG filter through `backdrop-filter`; elsewhere the
 * CSS falls back to a plain frost.
 */

type Preset = {
  /** Rim width, in px. */
  bezel: number;
  /** Maximum bend, in px. */
  depth: number;
  /** Blur on the face. 0 keeps the face clear. */
  frost: number;
  /** Blur on the rim. */
  soft: number;
  /** Face colour for glass that carries text. */
  tint?: "bar" | "float";
  /** Leave the rim untinted. */
  clearRim?: boolean;
  /** Which edges are lenses: all (default), or only the left and right. */
  edges?: "x";
};

const PRESETS: Record<string, Preset> = {
  search: {
    bezel: 18,
    depth: 6,
    frost: 2.5,
    soft: 0.4,
    tint: "bar",
    clearRim: true,
  },
  lozenge: { bezel: 9, depth: 3, frost: 0, soft: 0.4 },
  tip: { bezel: 12, depth: 4, frost: 6, soft: 1, tint: "float" },
  bar: { bezel: 14, depth: 4.5, frost: 8, soft: 0.8, tint: "float" },
  menu: { bezel: 12, depth: 3.5, frost: 10, soft: 1.6, tint: "float" },
};

const SVGNS = "http://www.w3.org/2000/svg";
export const OPTIC_DEFS_ID = "optic-defs";

export function canRefract() {
  if (typeof navigator === "undefined") return false;
  const brands =
    (
      navigator as Navigator & {
        userAgentData?: { brands: { brand: string }[] };
      }
    ).userAgentData?.brands ?? [];
  return brands.some((b) =>
    /Chromium|Google Chrome|Microsoft Edge/.test(b.brand),
  );
}

function makeMap(
  w: number,
  h: number,
  r: number,
  bezel: number,
  edges: Preset["edges"],
) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const hw = w / 2;
  const hh = h / 2;
  const put = (k: number, nx: number, ny: number, t: number) => {
    // Bezel slope: steep at the rim, flat on the face.
    const m = (1 - t) * (1 - t);
    // Sample inward, so content magnifies toward the rim.
    d[k] = 128 - nx * m * 127;
    d[k + 1] = 128 - ny * m * 127;
    d[k + 2] = Math.round(255 * Math.min(Math.max((t - 0.5) / 0.5, 0), 1));
    d[k + 3] = 255;
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4;
      if (edges === "x") {
        const dl = i + 0.5;
        const dr = w - i - 0.5;
        put(k, dl < dr ? -1 : 1, 0, Math.min(Math.min(dl, dr) / bezel, 1));
        continue;
      }
      const px = i + 0.5 - hw;
      const py = j + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r);
      const qy = Math.abs(py) - (hh - r);
      const inner = Math.min(Math.max(qx, qy), 0);
      const dist = -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + inner - r);
      let nx = 0;
      let ny = 0;
      if (qx > 0 && qy > 0) {
        const l = Math.hypot(qx, qy) || 1;
        nx = (qx / l) * Math.sign(px);
        ny = (qy / l) * Math.sign(py);
      } else if (qx > qy) nx = Math.sign(px);
      else ny = Math.sign(py);
      put(k, nx, ny, Math.min(Math.max(dist / bezel, 0), 1));
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

/** One displacement pass, keeping a single colour channel of the result. */
function disp(scale: number, channel: string, res: string) {
  return `<feDisplacementMap in="SourceGraphic" in2="map" scale="${scale.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="d${res}"/>
    <feColorMatrix in="d${res}" type="matrix" values="${channel}" result="${res}"/>`;
}

const filters = new Map<string, string>();
let nextId = 0;

function getFilter(w: number, h: number, r: number, p: Preset) {
  const key = `${w}x${h}r${r}|${p.bezel}|${p.depth}|${p.frost}|${p.soft}|${p.edges}|${p.tint}|${p.clearRim}`;
  const known = filters.get(key);
  if (known && document.getElementById(known)) return known;
  const defs = document.getElementById(OPTIC_DEFS_ID);
  if (!defs) return null;
  const id = `optic-${++nextId}`;
  const s = p.depth * 2;
  const R = "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0";
  const G = "0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0";
  const B = "0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0";
  const filter = document.createElementNS(SVGNS, "filter");
  filter.setAttribute("id", id);
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", String(w));
  filter.setAttribute("height", String(h));
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("primitiveUnits", "userSpaceOnUse");
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const face = p.frost
    ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${p.frost}" result="fr"/>
       ${p.tint ? `<feFlood class="o-tint-${p.tint}" result="tint"/><feComposite in="tint" in2="fr" operator="over" result="src"/>` : `<feOffset in="fr" result="src"/>`}`
    : `<feOffset in="SourceGraphic" result="src"/>`;
  filter.innerHTML = `<feImage href="${makeMap(w, h, r, p.bezel, p.edges)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>
    ${disp(s * 0.97, R, "r")}${disp(s, G, "g")}${disp(s * 1.03, B, "b")}
    <feBlend in="r" in2="g" mode="screen" result="rg"/>
    <feBlend in="rg" in2="b" mode="screen" result="refr"/>
    <feGaussianBlur in="refr" stdDeviation="${p.soft}" result="rimraw"/>
    ${p.tint && !p.clearRim ? `<feFlood class="o-tint-${p.tint}" flood-opacity=".5" result="rt"/><feComposite in="rt" in2="rimraw" operator="over" result="rim"/>` : `<feOffset in="rimraw" result="rim"/>`}
    <feColorMatrix in="map" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0" result="faceMask"/>
    ${face}
    <feComposite in="src" in2="faceMask" operator="in" result="faceimg"/>
    <feComposite in="faceimg" in2="rim" operator="over"/>`;
  defs.appendChild(filter);
  filters.set(key, id);
  return id;
}

/** Draws (or reuses) the refraction map for one glass element at its current size. */
export function applyGlass(el: HTMLElement) {
  const preset = PRESETS[el.dataset.glass ?? ""];
  if (!preset) return;
  const w = Math.round(el.offsetWidth);
  const h = Math.round(el.offsetHeight);
  if (!w || !h) return;
  const radius = Math.min(
    Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0,
    w / 2,
    h / 2,
  );
  const limit =
    preset.edges === "x"
      ? Math.floor(w / 2) - 1
      : Math.floor(Math.min(w, h) / 2) - 1;
  const bezel = Math.max(1, Math.min(preset.bezel, limit));
  const id = getFilter(w, h, Math.round(radius), {
    ...preset,
    bezel,
    depth: Math.min(preset.depth, bezel / 3),
  });
  if (id) el.style.setProperty("--refract", `url(#${id})`);
}

export function clearGlassFilters() {
  filters.clear();
}
