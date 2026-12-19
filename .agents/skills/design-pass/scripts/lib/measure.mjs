// Measurements that run inside the page (pass them to page.evaluate). They
// check the design language's measurable rules; see
// docs/maintainers/design-language.md.

/** Every element wider than its panel or the viewport, outermost first. */
export function findOverflow() {
  const path = (el) => {
    const parts = [];
    for (
      let n = el;
      n && n !== document.body && parts.length < 4;
      n = n.parentElement
    ) {
      const cls = [...n.classList]
        .filter((c) => !c.includes(":"))
        .slice(0, 2)
        .join(".");
      parts.unshift(n.tagName.toLowerCase() + (cls ? "." + cls : ""));
    }
    return parts.join(" > ");
  };
  const vw = document.documentElement.clientWidth;
  const out = [];
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.position === "fixed") continue;
    // Inside a scroller within the panel (a chip rail, a wide table) is
    // fine; that is its job. Outside a panel, only the viewport counts.
    let clipped = false;
    let panel = null;
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (p.classList.contains("o-panel")) {
        panel = p;
        break;
      }
      if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX))
        clipped = true;
    }
    // Decoration (aria-hidden art, like a slide's background) may bleed past
    // the box that clips it; only that box has to fit.
    const art = el.closest("[aria-hidden=true]");
    if (panel ? clipped : clipped && art) continue;
    const box = panel ? panel.getBoundingClientRect() : { left: 0, right: vw };
    const over = Math.max(r.right - box.right, box.left - r.left);
    if (over > 1)
      out.push({
        el: path(el),
        over: Math.round(over),
        in: panel ? "panel" : "viewport",
      });
  }
  // A page that scrolls sideways is the worst case; name it first.
  for (const el of document.querySelectorAll(
    "html, body, main, [data-scroll], .o-content, .o-main",
  )) {
    if (
      el.scrollWidth > el.clientWidth + 1 &&
      getComputedStyle(el).overflowX !== "hidden"
    )
      out.unshift({
        el: path(el) || el.tagName.toLowerCase(),
        over: el.scrollWidth - el.clientWidth,
        in: "page scroll",
      });
  }
  return out
    .filter((o, i) => !out.slice(0, i).some((p) => o.el.startsWith(p.el)))
    .slice(0, 25);
}

/**
 * The visible primary buttons in the current view: the open dialog if there
 * is one, else the page. The rule is one per view.
 */
export function visiblePrimaries() {
  const dialog = [...document.querySelectorAll("[role=dialog]")].find(
    (d) => d.getBoundingClientRect().width > 0,
  );
  const scope = dialog ?? document;
  return [...scope.querySelectorAll(".o-btn-primary")]
    .filter((b) => {
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      const s = getComputedStyle(b);
      return (
        s.visibility !== "hidden" && !b.closest("[inert], [aria-hidden=true]")
      );
    })
    .map((b) => b.textContent.trim().slice(0, 40));
}

/**
 * Text edges inside panels: a panel title starts at the panel's pad, and a
 * message with a lead icon starts at pad + lead icon + gap (a start step: the
 * same, inside its own step). Returns the ones that don't.
 */
export function offEdge() {
  const path = (el) =>
    el.tagName.toLowerCase() +
    "." +
    [...el.classList].slice(0, 2).join(".") +
    ` "${el.textContent.trim().slice(0, 30)}"`;
  const out = [];
  for (const panel of document.querySelectorAll(".o-panel")) {
    const pr = panel.getBoundingClientRect();
    if (!pr.width) continue;
    const css = getComputedStyle(panel);
    const pad = parseFloat(css.getPropertyValue("--o-pad")) || 20;
    const lead =
      pad +
      (parseFloat(css.getPropertyValue("--o-lead-ic")) || 20) +
      (parseFloat(css.getPropertyValue("--o-lead-gap")) || 12);
    const own = (el) => el.closest(".o-panel") === panel;
    const check = (el, allowed) => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const x = Math.round(r.left - pr.left);
      if (!allowed.some((a) => Math.abs(x - a) <= 1))
        out.push({ el: path(el), x, want: allowed.join(" or ") });
    };
    for (const el of panel.querySelectorAll(".o-msg:has(> .o-ic) > h3"))
      if (own(el)) check(el, [lead]);
    // Start steps sit side by side on wide screens: each title starts at the
    // lead edge of its own step, which has the panel's pad.
    for (const el of panel.querySelectorAll(".o-start-steps b")) {
      const li = el.closest("li");
      if (!own(el) || !li) continue;
      const r = el.getBoundingClientRect();
      const x = Math.round(r.left - li.getBoundingClientRect().left);
      if (r.width && Math.abs(x - lead) > 1)
        out.push({ el: path(el), x, want: `${lead} in its step` });
    }
    for (const el of panel.querySelectorAll(".o-panel-title"))
      if (own(el)) check(el, [pad, lead]);
  }
  return out.slice(0, 15);
}

/** Does the focused element show a focus ring? Runs after each Tab press. */
export function focusState() {
  let el = document.activeElement;
  if (!el || el === document.body) return null;
  // A widget in a shadow root reports its host as focused; the focused element
  // is inside.
  while (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  // A closed shadow root (Cloudflare Turnstile) can't be read at all. Its host
  // is an empty element that can't take focus itself, so focus is inside the
  // widget, which draws its own ring.
  const closedHost =
    !el.hasAttribute("tabindex") &&
    !el.isContentEditable &&
    el.childElementCount === 0 &&
    !el.textContent.trim() &&
    !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName);
  if (closedHost)
    return { el: "widget (focus is inside it)", visible: true, onScreen: true };
  // Tabbing into an iframe moves focus into the framed document; its ring is
  // drawn there, where this page can't read it. Check that page on its own.
  if (el.tagName === "IFRAME")
    return {
      el: "iframe (focus is inside the frame)",
      visible: true,
      onScreen: true,
    };
  // A ring that fades in (transition-all) reads as missing mid-transition:
  // jump every running transition on and around the element to its end.
  for (let n = el; n && n !== document.body; n = n.parentElement)
    for (const a of n.getAnimations()) a.finish();
  for (const a of el.nextElementSibling?.getAnimations() ?? []) a.finish();
  const probe = document.createElement("i");
  probe.style.color = "var(--o-focus)";
  document.body.append(probe);
  const ring = getComputedStyle(probe).color;
  probe.remove();
  const shows = (n) => {
    if (!n) return false;
    const s = getComputedStyle(n);
    if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1)
      return true;
    return [s.boxShadow, s.borderColor].some((v) => v.includes(ring));
  };
  // The ring may be drawn on a styled sibling (a checkbox's box) or on the
  // field that wraps an input.
  const visible =
    shows(el) ||
    shows(el.nextElementSibling) ||
    shows(el.parentElement) ||
    shows(el.parentElement?.parentElement);
  const r = el.getBoundingClientRect();
  return {
    el:
      el.tagName.toLowerCase() +
      ([...el.classList]
        .slice(0, 2)
        .map((c) => "." + c)
        .join("") || "") +
      ` "${(el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 30)}"`,
    visible,
    onScreen: r.width > 0 && r.height > 0,
  };
}

/** Installed before the page loads: collects layout shifts not caused by input. */
export function recordShifts() {
  window.__shifts = [];
  const name = (n) =>
    n && n.tagName
      ? n.tagName.toLowerCase() +
        [...n.classList]
          .filter((c) => !c.includes(":"))
          .slice(0, 2)
          .map((c) => "." + c)
          .join("")
      : "?";
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (e.hadRecentInput) continue;
      window.__shifts.push({
        value: e.value,
        t: Math.round(e.startTime),
        // What moved, and by how much: "section.o-panel ↓96 ↕-40" is a
        // panel pushed 96px down whose height changed by 40px.
        sources: (e.sources ?? []).map((s) => {
          const dy = Math.round(s.currentRect.top - s.previousRect.top);
          const dh = Math.round(s.currentRect.height - s.previousRect.height);
          return `${name(s.node)} ↓${dy}${dh ? ` ↕${dh}` : ""}`;
        }),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
}
