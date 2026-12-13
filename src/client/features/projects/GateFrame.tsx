import { createContext, useContext, type ReactNode } from "react";
import { PageFrame, Panel, SectionMessage } from "@/client/components/optic";

const GateHeadContext = createContext<ReactNode>(null);

/** Set by an area's layout: the title row its gates show (Prompt Tracking…). */
export const GateHeadProvider = GateHeadContext.Provider;

/**
 * A setup screen that stands in for a page until it can run (website, AI
 * research, OpenRouter key). It keeps the page's own title row and puts the
 * card where the page's content starts, so the nav item you clicked still
 * names the page you are on.
 */
export function GateFrame({ children }: { children: ReactNode }) {
  const head = useContext(GateHeadContext);
  return (
    <PageFrame head={head}>
      <div className="o-gate">{children}</div>
    </PageFrame>
  );
}

export function GateLoading() {
  return (
    <GateFrame>
      <Panel>
        <span className="o-sr" role="status">
          Loading project setup
        </span>
        <SectionMessage
          size="page"
          title={
            <span
              className="o-ghost"
              style={{ width: 196, height: 14, marginBlock: 7 }}
            />
          }
        >
          <span className="o-ghost" style={{ width: 356, marginBlock: 6 }} />
        </SectionMessage>
      </Panel>
    </GateFrame>
  );
}
