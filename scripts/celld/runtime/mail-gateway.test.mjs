import { test } from "node:test";
import assert from "node:assert/strict";
import { createMailGateway, parseMessage } from "./mail-gateway.mjs";

const secret = "s".repeat(64);
const message = {
  to: "teammate@example.com",
  subject: "You're invited",
  text: "Accept: https://seo.example.com/accept-invitation/1",
};

async function post(gateway, { headers = {}, body = message } = {}) {
  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  try {
    return await fetch(`http://127.0.0.1:${gateway.address().port}/`, {
      method: "POST",
      headers: { "x-mail-secret": secret, ...headers },
      body: JSON.stringify(body),
    });
  } finally {
    gateway.close();
  }
}

test("refuses recipients and subjects that could add recipients or headers", () => {
  for (const to of [
    "a@example.com, b@example.com",
    "a@example.com\r\nBcc: b@example.com",
    "Name <a@example.com>",
    "not-an-address",
  ])
    assert.throws(() => parseMessage({ ...message, to }), to);
  assert.throws(() =>
    parseMessage({ ...message, subject: "Hi\r\nBcc: b@example.com" }),
  );
});

test("sends only for callers holding the secret", async () => {
  const sent = [];
  const send = async (value) => sent.push(value);
  const denied = await post(createMailGateway(secret, send), {
    headers: { "x-mail-secret": "wrong" },
  });
  assert.equal(denied.status, 404);
  assert.equal(sent.length, 0);

  const accepted = await post(createMailGateway(secret, send));
  assert.equal(accepted.status, 204);
  assert.deepEqual(sent, [message]);
});

test("answers 503 when no SMTP server is configured", async () => {
  const response = await post(createMailGateway(secret, undefined));
  assert.equal(response.status, 503);
});
