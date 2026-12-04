import { randomBytes } from "node:crypto";
import { cp, mkdir, readFile, rename, writeFile } from "node:fs/promises";

const root = "/config";
await mkdir(root, { recursive: true, mode: 0o700 });
const secretsFile = `${root}/secrets.json`;
let secrets = {};
try {
  secrets = JSON.parse(await readFile(secretsFile, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
// Installations created before a secret existed get it on their next start;
// secrets already written never change.
const missing = [
  "BETTER_AUTH_SECRET",
  "OPENSEO_OPERATOR_SECRET",
  "CRAWL_GATEWAY_SECRET",
  "MAIL_GATEWAY_SECRET",
].filter((key) => !secrets[key]);
if (missing.length) {
  for (const key of missing) secrets[key] = randomBytes(32).toString("hex");
  // Written beside the file and renamed over it, so a failed write never
  // leaves a half-written secrets file.
  await writeFile(`${secretsFile}.tmp`, JSON.stringify(secrets), {
    mode: 0o600,
  });
  await rename(`${secretsFile}.tmp`, secretsFile);
}
// password: email and password accounts (the first visitor creates the
// admin's, invitations add the rest). local_noauth: no sign-in and one admin
// user, as the old Docker image ran (private networks only).
const authMode = process.env.AUTH_MODE || "password";
if (!["password", "local_noauth"].includes(authMode))
  throw new Error("AUTH_MODE must be password or local_noauth");
const url = new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3001");
if (
  url.protocol !== "https:" &&
  !(
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
) {
  throw new Error("BETTER_AUTH_URL must use HTTPS, except on loopback");
}
if (
  url.pathname !== "/" ||
  url.search ||
  url.hash ||
  url.username ||
  url.password
)
  throw new Error("BETTER_AUTH_URL must be an origin");
// Email is optional: with SMTP_URL set, the mail gateway sends invitations and
// password resets. It reads SMTP_URL and MAIL_FROM itself; only the check that
// they make sense runs here, where people read the log.
const smtpUrl = process.env.SMTP_URL;
if (smtpUrl) {
  let protocol;
  try {
    protocol = new URL(smtpUrl).protocol;
  } catch {
    throw new Error(
      "SMTP_URL must be a URL such as smtps://user:password@smtp.example.com:465",
    );
  }
  if (!["smtp:", "smtps:"].includes(protocol))
    throw new Error("SMTP_URL must start with smtp:// or smtps://");
  if (!process.env.MAIL_FROM)
    throw new Error("Set MAIL_FROM, the address OpenSEO sends email from");
}
await cp("/opt/openseo", `${root}/app`, { recursive: true });
const config = JSON.parse(await readFile(`${root}/app/wrangler.json`, "utf8"));
const allowed = [
  "DATAFORSEO_API_KEY",
  "TREG_API_TOKEN",
  "CONTEXT_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "OPENROUTER_MODEL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_MAPS_API_KEY",
  "CRAWLER_ACCESS_SECRET",
];
config.vars = {
  ...secrets,
  BETTER_AUTH_URL: url.origin,
  CRAWL_GATEWAY_URL: "http://crawl-gateway:8090",
  ...(smtpUrl ? { MAIL_GATEWAY_URL: "http://mail-gateway:8091" } : {}),
  AUTH_MODE: authMode,
  DATABASE_PROVIDER: "d1",
  OPENSEO_TELEMETRY_DISABLED: "true",
  DO_NOT_TRACK: "1",
};
for (const key of allowed)
  if (process.env[key]) config.vars[key] = process.env[key];
await writeFile(`${root}/app/wrangler.json`, JSON.stringify(config), {
  mode: 0o600,
});
console.log(
  `Standalone configuration prepared for AUTH_MODE=${authMode}, email ${smtpUrl ? "on" : "off"} (secret values omitted).`,
);
