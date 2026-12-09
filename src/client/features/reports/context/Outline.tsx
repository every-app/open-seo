import { useEffect, useRef, useState } from "react";
import { useLozenge } from "@/client/components/optic";

export type OutlineItem = {
  /** The id of the element the link scrolls to. */
  anchor: string;
  label: string;
  count?: number;
  /** Fields under a section, each with whether it is filled or has unsaved edits. */
  fields?: {
    anchor: string;
    label: string;
    state: "filled" | "empty" | "unsaved";
  }[];
};

const FIELD_STATE_LABEL = {
  filled: "Filled in",
  empty: "Empty",
  unsaved: "Unsaved changes",
};

function scrollTo(anchor: string) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document
    .getElementById(anchor)
    ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/**
 * The page's sections in a rail beside the form: where you are (a glass
 * lozenge on the current section), what is filled in, and what has unsaved
 * edits. A long form stays navigable without scrolling past everything.
 */
export function Outline({ items }: { items: OutlineItem[] }) {
  const navRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const lozengeRef = useRef<HTMLSpanElement>(null);
  const [current, setCurrent] = useState(items[0]?.anchor ?? "");
  useLozenge(boxRef, lozengeRef, current);

  // The current section is the last one whose top has passed the upper third
  // of the scroll area, or the last one once the page bottoms out.
  const anchors = items.map((item) => item.anchor).join(" ");
  useEffect(() => {
    const scroller = navRef.current?.closest<HTMLElement>(".o-scroll");
    if (!scroller) return;
    const ids = anchors.split(" ");
    const sync = () => {
      const top =
        scroller.getBoundingClientRect().top +
        Math.min(240, scroller.clientHeight / 3);
      const atEnd =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      let next = ids[0] ?? "";
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= top) next = id;
      }
      if (atEnd && scroller.scrollTop > 0) next = ids[ids.length - 1] ?? next;
      setCurrent(next);
    };
    sync();
    scroller.addEventListener("scroll", sync, { passive: true });
    return () => scroller.removeEventListener("scroll", sync);
  }, [anchors]);

  return (
    <nav ref={navRef} className="o-cx-rail" aria-label="On this page">
      <div ref={boxRef} className="o-cx-rail-box">
        <span ref={lozengeRef} className="o-lz o-thick o-cast" aria-hidden />
        <ul className="o-cx-rail-list">
          {items.map((item) => (
            <li key={item.anchor}>
              <a
                href={`#${item.anchor}`}
                className="o-cx-rail-link"
                data-lz-on={current === item.anchor ? "" : undefined}
                aria-current={current === item.anchor ? "location" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  scrollTo(item.anchor);
                }}
              >
                <span>{item.label}</span>
                {item.count ? (
                  <span className="o-cx-rail-count">{item.count}</span>
                ) : null}
              </a>
              {item.fields ? (
                <ul className="o-cx-rail-fields">
                  {item.fields.map((field) => (
                    <li key={field.anchor}>
                      <a
                        href={`#${field.anchor}`}
                        className="o-cx-rail-field"
                        onClick={(event) => {
                          event.preventDefault();
                          scrollTo(field.anchor);
                        }}
                      >
                        <i data-state={field.state} aria-hidden />
                        <span>{field.label}</span>
                        <span className="o-sr">
                          {FIELD_STATE_LABEL[field.state]}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
