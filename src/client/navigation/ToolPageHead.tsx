import { useReadOnly } from "@/client/features/team/readOnly";
import { Link, getRouteApi, useMatchRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { PageHead } from "@/client/components/optic";
import { NavSeg, navLinkActive } from "@/client/features/settings/optic/layout";
import { Tool, rememberTab, toolTabs } from "./items";

const projectRoute = getRouteApi("/_app/p/$projectId");

export function ToolPageHead({
  tool,
  description,
  actions,
  tabs,
}: {
  tool: Tool;
  description: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
}) {
  const matchRoute = useMatchRoute();
  const showNav = !useReadOnly() || tool === Tool.RankTracking;
  const { projectId } = projectRoute.useParams();
  return (
    <>
      <PageHead title={tool} description={description} />
      {(showNav || (!tabs && actions)) && (
        <div className="o-tool-nav">
          {showNav && (
            <NavSeg label={tool}>
              {toolTabs[tool].map(({ to, label, icon: Icon }) => (
                <Link
                  key={to}
                  to={to}
                  params={{ projectId }}
                  search={matchRoute({ to }) ? true : {}}
                  activeOptions={{ exact: true, includeSearch: false }}
                  activeProps={navLinkActive}
                  onClick={() => rememberTab(projectId, tool, to)}
                >
                  {Icon && <Icon aria-hidden />}
                  <span>
                    {tool === Tool.AiVisibility && (
                      <span className="max-[520px]:sr-only">Prompt </span>
                    )}
                    {label}
                  </span>
                </Link>
              ))}
            </NavSeg>
          )}
          {!tabs && actions && (
            <div className="o-page-head-actions">{actions}</div>
          )}
        </div>
      )}
      {tabs && (
        <div className="o-head">
          {tabs}
          {actions}
        </div>
      )}
    </>
  );
}
