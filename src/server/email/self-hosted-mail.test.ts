import { describe, expect, it, vi } from "vitest";
import { sendSelfHostedPasswordResetEmail } from "./self-hosted-mail";

const { workerEnv, send } = vi.hoisted(() => ({
  workerEnv: {} as Record<string, string>,
  send: vi.fn(async () => {}),
}));
vi.mock("cloudflare:workers", () => ({ env: workerEnv }));
vi.mock("worker-mailer", () => ({ WorkerMailer: { send } }));

describe("self-hosted email over SMTP", () => {
  it("connects with the credentials and sender the operator set", async () => {
    workerEnv.SMTP_URL = "smtps://seo%40example.com:p%40ss@smtp.example.com";
    workerEnv.MAIL_FROM = "Example SEO <seo@example.com>";

    await sendSelfHostedPasswordResetEmail({
      email: "user@example.com",
      resetUrl: "https://seo.example.com/reset-password?token=t",
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.example.com",
        port: 465,
        secure: true,
        startTls: false,
        credentials: { username: "seo@example.com", password: "p@ss" },
        authType: ["plain", "login"],
      }),
      expect.objectContaining({
        from: { name: "Example SEO", email: "seo@example.com" },
        to: "user@example.com",
      }),
    );
  });
});
