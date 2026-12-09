import { useEffect, useRef, useState } from "react";
import { ArrowsInIcon } from "@phosphor-icons/react";
import { REPORT_IFRAME_SANDBOX } from "@/shared/report-sandbox";

/**
 * The only place the app renders model-written HTML. Everything that keeps it
 * safe is the `sandbox` attribute plus the CSP the document response sets; the
 * token list is shared with that header so a link behaves the same framed and
 * top-level, and `allow-same-origin` is never added.
 *
 * Framed, the document is served byte for byte: the app injects nothing here.
 * The only injection is the print script on `?print=1`, which this viewer
 * never requests.
 *
 * Reports are white documents (the report skill keeps one light look on screen
 * and on paper), so the sheet is white from the first frame and a
 * document-shaped placeholder sits on it until the report loads: no flash from
 * the glass to white. The sandbox hides the response status from the app, so a
 * failed load shows the error text the render route writes into the frame.
 */
export function ReportViewer({ src, title }: { src: string; title: string }) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  return (
    <div className="o-rp-sheet">
      <iframe
        src={src}
        sandbox={REPORT_IFRAME_SANDBOX}
        referrerPolicy="no-referrer"
        title={title}
        onLoad={() => setLoadedSrc(src)}
      />
      {loadedSrc !== src ? <SheetPlaceholder /> : null}
    </div>
  );
}

/** The report's opening screen in outline: title, byline, verdict, plan. */
export function SheetPlaceholder() {
  return (
    <div className="o-rp-sheet-wait" aria-busy aria-label="Loading the report">
      <i style={{ width: "42%", height: 36 }} />
      <i style={{ width: "30%", marginTop: 22 }} />
      <i style={{ width: "58%", height: 16, marginTop: 52 }} />
      <i style={{ width: "52%", height: 16, marginTop: 10 }} />
      <i style={{ width: "36%", height: 16, marginTop: 10 }} />
      <i style={{ width: "20%", height: 20, marginTop: 52 }} />
      {[46, 40, 50].map((width, index) => (
        <span key={index}>
          <i style={{ width: 18, height: 18 }} />
          <i style={{ width: `${width}%` }} />
        </span>
      ))}
    </div>
  );
}

// Esc leaves the expanded view. The listener is on the parent window, and the
// expanded body is almost entirely the sandboxed iframe: one click inside
// moves focus into the frame, which has no scripts and so cannot forward the
// key. Focusing Exit on entry keeps Esc working until the reader clicks into
// the report; Exit is the guaranteed path.
export function FullScreenReport({
  reportId,
  title,
  onExit,
}: {
  reportId: string;
  title: string;
  onExit: () => void;
}) {
  const exitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    exitRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onExit();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onExit]);

  return (
    <div className="o-area-reports">
      <div className="o-rd-full" role="dialog" aria-modal aria-label={title}>
        <div className="o-rd-full-bar">
          <span className="o-rd-full-title" title={title}>
            {title}
          </span>
          <button
            ref={exitRef}
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={onExit}
          >
            <ArrowsInIcon aria-hidden />
            Exit full screen
            <kbd className="o-kbd">Esc</kbd>
          </button>
        </div>
        <ReportViewer src={`/r/${reportId}`} title={title} />
      </div>
    </div>
  );
}
