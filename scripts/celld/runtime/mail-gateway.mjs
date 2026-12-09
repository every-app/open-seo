// Sends the app's account emails (invitations, password resets) through the
// operator's SMTP server. The runtime cannot open SMTP connections itself, so
// it posts each message here, the same way user-supplied crawls go through
// crawl-gateway.mjs. Bundled with nodemailer at image build time (the runtime
// image has no node_modules).
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import nodemailer from "nodemailer";

const MAX_BODY_BYTES = 128 * 1024;
// One address, no display name: the app only ever writes to the address a
// person typed, and a comma or line break must not add recipients or headers.
const ADDRESS = /^[^\s@,;<>"]+@[^\s@,;<>"]+$/;

export function parseMessage(body) {
  const { to, subject, text } = body ?? {};
  if (typeof to !== "string" || to.length > 320 || !ADDRESS.test(to))
    throw new Error("Invalid recipient");
  if (
    typeof subject !== "string" ||
    !subject ||
    subject.length > 300 ||
    /[\r\n]/.test(subject)
  )
    throw new Error("Invalid subject");
  if (typeof text !== "string" || !text || text.length > 64 * 1024)
    throw new Error("Invalid text");
  return { to, subject, text };
}

async function readJson(incoming) {
  let size = 0;
  const chunks = [];
  for await (const chunk of incoming) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("Message too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// send is undefined when the operator has not set SMTP_URL: every request then
// answers 503, and the app never calls here because MAIL_GATEWAY_URL is unset.
export function createMailGateway(secret, send) {
  if (typeof secret !== "string" || secret.length < 32)
    throw new Error("Missing gateway secret");
  const expected = Buffer.from(secret);
  return createServer(async (incoming, response) => {
    const supplied = Buffer.from(
      String(incoming.headers["x-mail-secret"] ?? ""),
    );
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      response.writeHead(404).end();
      return;
    }
    if (incoming.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    if (!send) {
      response.writeHead(503).end("Email is not configured");
      return;
    }
    let message;
    try {
      message = parseMessage(await readJson(incoming));
    } catch (error) {
      response.writeHead(400).end(error.message);
      return;
    }
    try {
      await send(message);
      response.writeHead(204).end();
    } catch (error) {
      // The SMTP server's answer, so the runtime log says why (bad password,
      // refused sender). It never contains the SMTP credentials.
      console.error("Email send failed:", error.message);
      response.writeHead(502).end("Email send failed");
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { MAIL_GATEWAY_SECRET } = JSON.parse(
    await readFile("/config/secrets.json", "utf8"),
  );
  const { SMTP_URL, MAIL_FROM } = process.env;
  let send;
  if (SMTP_URL) {
    const transport = nodemailer.createTransport(SMTP_URL);
    send = (message) => transport.sendMail({ from: MAIL_FROM, ...message });
    console.log("Email is on.");
  } else {
    console.log("Email is off: SMTP_URL is not set.");
  }
  createMailGateway(MAIL_GATEWAY_SECRET, send).listen(8091, "0.0.0.0");
}
