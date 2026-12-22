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
