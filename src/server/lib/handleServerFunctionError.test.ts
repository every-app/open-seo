import { expect, it, vi } from "vitest";
import { waitUntil } from "cloudflare:workers";
import { AppError } from "@/server/lib/errors";
import { handleServerFunctionError } from "@/server/lib/handleServerFunctionError";

const send = vi.hoisted(() =>
  vi.fn<
    (
      error: Error,
      userId: string,
      properties: Record<string, string>,
    ) => Promise<void>
  >(),
);
vi.mock("cloudflare:workers", () => ({
  waitUntil: vi.fn(),
  env: { POSTHOG_PUBLIC_KEY: "phc_test", POSTHOG_HOST: "https://ph.test" },
}));
vi.mock("@/lib/auth", () => ({
  getAuth: () => ({
    api: { getSession: async () => ({ user: { id: "private-user" } }) },
  }),
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => true,
}));
vi.mock("posthog-node", () => ({
  PostHog: class {
    captureExceptionImmediate = send;
    shutdown = async () => {};
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () =>
    new Request("https://app.test/_serverFn/private-value?token=secret", {
      method: "POST",
      headers: { "x-request-id": "untrusted-id" },
    }),
}));

it("links the server log to error tracking without logging customer data", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new AppError("DATAFORSEO_AUTH_FAILED", "private query", {
    response: "private provider body",
  });
  error.cause = new Error("private credentials");

  await expect(
    Promise.reject(error).catch(handleServerFunctionError),
  ).rejects.toThrow(/^DATAFORSEO_AUTH_FAILED$/);
  await vi.mocked(waitUntil).mock.calls[0]?.[0];

  const [reported, userId, properties] = send.mock.calls[0];
  expect(properties.correlationId).toMatch(/^[0-9a-f-]{36}$/);
  const fields = {
    errorCode: "DATAFORSEO_AUTH_FAILED",
    method: "POST",
    path: "/_serverFn",
    correlationId: properties.correlationId,
  };
  expect(log.mock.calls).toEqual([["server.function error", fields]]);
  expect(userId).toBe("private-user");
  expect(properties).toEqual({ source: "server", ...fields });
  expect(reported.message).toBe(fields.errorCode);
  expect(reported).not.toHaveProperty("details");
  expect(reported.stack).not.toContain(error.message);
  expect(reported.cause).toMatchObject({ message: "message redacted" });
});

it("does not attach a raw rejection value to the client error", async () => {
  const result = Promise.reject({ response: "private body" }).catch(
    handleServerFunctionError,
  );
  await expect(result).rejects.toThrow(/^INTERNAL_ERROR$/);
  await expect(result).rejects.not.toHaveProperty("cause");
});
