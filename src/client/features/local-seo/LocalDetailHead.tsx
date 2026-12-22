import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { PageFrame, PageHead } from "@/client/components/optic";
import { PointGhostRows } from "./LocalPointResults";

/** "Google Maps › business": the way back leads the title row. */
export function DetailHead({
  projectId,
  title,
  description,
  actions,
}: {
  projectId: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <PageHead
      parent={
        <Link
          className="o-crumb-link"
          to="/p/$projectId/local-seo"
          params={{ projectId }}
        >
          Google Maps
        </Link>
      }
      title={title}
      description={description}
      actions={actions}
    />
  );
}

/** First load: the page keeps its shape while the business loads. */
export function DetailLoading({ projectId }: { projectId: string }) {
  return (
    <PageFrame
      head={
        <DetailHead
          projectId={projectId}
          title={
            <span className="o-ghost" style={{ width: 220, height: 12 }} />
          }
          description={
            <span className="o-ghost" style={{ width: 360, height: 10 }} />
          }
        />
      }
    >
      <section
        className="o-panel o-overview o-ls-ov o-thick o-cast"
        aria-busy
        aria-label="Loading"
      >
        <div className="o-ov-main">
          <div className="o-ov-top">
            <div className="o-ov-head">
              <span className="o-ghost" style={{ width: 200, height: 14 }} />
            </div>
            <div className="o-metrics">
              {[56, 48, 64].map((width) => (
                <div key={width} className="o-metric">
                  <span className="o-ghost" style={{ width: 84, height: 6 }} />
                  <span
                    className="o-ghost"
                    style={{ width, height: 14, marginTop: 14 }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="o-ls-map-sec">
            <div className="o-sub-head">
              <span className="o-ghost" style={{ width: 120 }} />
            </div>
            <div className="o-ls-well" />
          </div>
        </div>
        <div className="o-serp o-ls-point">
          <div className="o-sub-head">
            <span className="o-ghost" style={{ width: 96 }} />
          </div>
          <PointGhostRows />
        </div>
      </section>
    </PageFrame>
  );
}
