import { expect, it } from "vitest";
import { getProjectNavGroups } from "./items";

function links(hasAccess: boolean) {
  return getProjectNavGroups("project", hasAccess)[0].items.map(
    (item) => item.to,
  );
}

it("shows Agent in project navigation only with access", () => {
  expect(links(false)).not.toContain("/agent");
  expect(links(true)).toContain("/agent");
});

it("keeps read-only navigation on saved results even when the agent rollout is on", () => {
  const routes = getProjectNavGroups("project", true, true).flatMap((group) =>
    group.items.map((item) => item.to),
  );
  expect(routes).toContain("/p/$projectId/saved");
  expect(routes).toContain("/p/$projectId/ai-visibility");
  expect(routes).not.toContain("/agent");
  expect(routes).not.toContain("/p/$projectId/backlinks");
  expect(routes).not.toContain("/p/$projectId/domain");
});
