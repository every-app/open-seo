import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleLoopsWebhookRequest, LOOPS_WEBHOOK_PATH } from "./loops-webhook";

const SECRET_BYTES = "loops-test-webhook-secret";
const SECRET = `whsec_${Buffer.from(SECRET_BYTES).toString("base64")}`;
const PRODUCT_UPDATES_LIST_ID = "cmv8h2w2p24js0j0b5e6h5rfg";

const { testDb, envValues } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return {
    testDb: await createAiVisibilityTestDb(),
    envValues: {
      LOOPS_WEBHOOK_SECRET: undefined as string | undefined,
      LOOPS_PRODUCT_UPDATES_LIST_ID: undefined as string | undefined,
    },
  };
});

vi.mock("cloudflare:workers", () => ({
  env: { DATABASE_PROVIDER: "d1" },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/server/lib/posthog", () => ({
  captureServerError: vi.fn(),
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: keyof typeof envValues) => envValues[name],
}));

beforeEach(async () => {
  envValues.LOOPS_WEBHOOK_SECRET = SECRET;
  envValues.LOOPS_PRODUCT_UPDATES_LIST_ID = PRODUCT_UPDATES_LIST_ID;
  await testDb.client.executeMultiple(`
    DELETE FROM user;
    INSERT INTO user (id, name, email, email_verified, product_updates_opt_in) VALUES
      ('u-ann', 'Ann', 'ann@example.com', 1, 1),
      ('u-bob', 'Bob', 'bob@example.com', 1, 1);
  `);
});

async function signedRequest(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  const id = "msg_loops_1";
  const timestamp = Math.floor(Date.now() / 1_000);
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(SECRET_BYTES),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`),
  );
  return new Request(`https://app.example${LOOPS_WEBHOOK_PATH}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": `v1,${Buffer.from(sig).toString("base64")}`,
    },
    body,
  });
}

async function optInOf(userId: string) {
  const res = await testDb.client.execute({
    sql: `SELECT product_updates_opt_in FROM user WHERE id = ?`,
    args: [userId],
  });
  return res.rows[0]?.product_updates_opt_in;
}

describe("handleLoopsWebhookRequest", () => {
  it("fails closed when the signing secret is missing or the signature is invalid", async () => {
    envValues.LOOPS_WEBHOOK_SECRET = undefined;
    const unconfigured = await handleLoopsWebhookRequest(
      await signedRequest({
        eventName: "contact.unsubscribed",
        contactIdentity: { userId: "u-ann", email: "ann@example.com" },
      }),
    );
    expect(unconfigured.status).toBe(503);

    envValues.LOOPS_WEBHOOK_SECRET = SECRET;
    const invalid = await handleLoopsWebhookRequest(
      new Request(`https://app.example${LOOPS_WEBHOOK_PATH}`, {
        method: "POST",
        headers: {
          "webhook-id": "msg_1",
          "webhook-timestamp": String(Math.floor(Date.now() / 1_000)),
          "webhook-signature": "v1,d3Jvbmc=",
        },
        body: JSON.stringify({
          eventName: "contact.unsubscribed",
          contactIdentity: { userId: "u-ann", email: "ann@example.com" },
        }),
      }),
    );
    expect(invalid.status).toBe(401);
    expect(await optInOf("u-ann")).toBe(1);
  });

  it.each([
    ["contact.unsubscribed", { userId: "u-ann", email: "ann@example.com" }],
    ["email.hardBounced", { userId: null, email: "ANN@EXAMPLE.COM" }],
    ["email.spamReported", { userId: "u-ann", email: "ann@example.com" }],
  ])(
    "opts out product updates on %s (matching userId or case-insensitive email)",
    async (eventName, contactIdentity) => {
      const response = await handleLoopsWebhookRequest(
        await signedRequest({
          eventName,
          eventTime: 1734425918,
          webhookSchemaVersion: "1.0.0",
          contactIdentity,
        }),
      );
      expect(response.status).toBe(200);
      expect(await optInOf("u-ann")).toBe(0);
      expect(await optInOf("u-bob")).toBe(1);
    },
  );

  it("opts out on contact.mailingList.unsubscribed only for the Product Updates list", async () => {
    const otherList = await handleLoopsWebhookRequest(
      await signedRequest({
        eventName: "contact.mailingList.unsubscribed",
        contactIdentity: { userId: "u-ann", email: "ann@example.com" },
        mailingList: { id: "some-other-list" },
      }),
    );
    expect(otherList.status).toBe(200);
    expect(await optInOf("u-ann")).toBe(1);

    const productUpdates = await handleLoopsWebhookRequest(
      await signedRequest({
        eventName: "contact.mailingList.unsubscribed",
        contactIdentity: { userId: "u-ann", email: "ann@example.com" },
        mailingList: { id: PRODUCT_UPDATES_LIST_ID },
      }),
    );
    expect(productUpdates.status).toBe(200);
    expect(await optInOf("u-ann")).toBe(0);
  });
});
