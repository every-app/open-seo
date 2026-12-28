import { expect, it } from "vitest";
import { AUTH_MODES } from "@/lib/auth-mode";
import { isStaffRequest } from "./isStaffRequest";

const STAFF_HOST = "staff.example.com";
const staff = new Request(`https://${STAFF_HOST}/mcp`);

it("answers on the staff address of our own OpenSEO only", () => {
  const answers = AUTH_MODES.filter((AUTH_MODE) =>
    isStaffRequest(staff, { AUTH_MODE, STAFF_HOST }),
  );
  expect(answers).toEqual(["hosted"]);
  expect(isStaffRequest(staff, { STAFF_HOST })).toBe(false);
});

it.each([undefined, ""])("is off while STAFF_HOST is %j", (unset) => {
  const env = { AUTH_MODE: "hosted", STAFF_HOST: unset };
  expect(isStaffRequest(staff, env)).toBe(false);
});

it("ignores a forwarded header that names the staff address", () => {
  const request = new Request("http://app.example.com/mcp", {
    headers: { "x-forwarded-host": STAFF_HOST, "x-forwarded-proto": "https" },
  });
  expect(isStaffRequest(request, { AUTH_MODE: "hosted", STAFF_HOST })).toBe(
    false,
  );
});
