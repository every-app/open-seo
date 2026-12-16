import { expect, it, vi } from "vitest";
import { AppError } from "@/server/lib/errors";
import { captureServerError } from "@/server/lib/posthog";

const { captureExceptionImmediate } = vi.hoisted(() => ({
  captureExceptionImmediate: vi.fn<(error: Error) => Promise<void>>(),
}));
vi.mock("cloudflare:workers", () => ({
  env: { POSTHOG_PUBLIC_KEY: "phc_test", POSTHOG_HOST: "https://ph.test" },
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => true,
}));
vi.mock("posthog-node", () => ({
  PostHog: class {
    captureExceptionImmediate = captureExceptionImmediate;
    shutdown = async () => {};
  },
}));

it("reports errors without their messages, which can quote customer content", async () => {
  const error = new AppError(
    "INTERNAL_ERROR",
    "Failed query: insert into keywords\nparams: coffee at home\n    at acme.test",
  );
  const upstream = new Error(
    "Provider refused the connection\n    at acme.test",
  );
  upstream.name = "Request to acme.test";
  error.cause = upstream;

  await captureServerError(error);

  const sent = captureExceptionImmediate.mock.calls[0]?.[0];
  expect(sent?.stack).toMatch(/^AppError: INTERNAL_ERROR\n\s+at /);
  expect(sent?.stack).not.toMatch(/coffee|acme/);
  const cause = sent?.cause instanceof Error ? sent.cause : undefined;
  expect(cause?.name).toBe("Error");
  expect(cause?.message).toBe("message redacted");
  expect(cause?.stack).not.toContain("acme");
});

it("describes uncoded errors by the status or code they carry", async () => {
  const error = new Error("Failed query: select role from member");
  error.stack = "Custom database diagnostic\n    at acme.test";
  error.cause = Object.assign(new Error("terminating connection"), {
    code: "57P01",
  });

  await captureServerError(error);

  const sent = captureExceptionImmediate.mock.calls[0]?.[0];
  expect(sent?.message).toBe("57P01");
  expect(sent?.stack).toBe("Error: 57P01");
});

it("keeps failed exception reports out of routine logs", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  captureExceptionImmediate.mockRejectedValueOnce(new Error("private payload"));

  await captureServerError(new Error("private query"));

  expect(log.mock.calls).toEqual([["posthog server exception capture failed"]]);
});
