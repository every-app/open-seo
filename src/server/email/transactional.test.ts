import { expect, it, vi } from "vitest";
import {
  sendAccountDeletionScheduledEmail,
  sendHostedInvitationEmail,
} from "./transactional";

const send = vi.hoisted(() => vi.fn<SendEmail["send"]>());
vi.mock("cloudflare:workers", () => ({
  env: {
    BETTER_AUTH_URL: "https://app.example.com",
    TRANSACTIONAL_EMAIL: { send },
  },
}));

it("keeps invitation text and query parameters out of the markup", async () => {
  send.mockResolvedValueOnce({ messageId: "invite" });
  await sendHostedInvitationEmail({
    email: "ada@example.com",
    inviterName: "Alice <admin>",
    inviterEmail: "alice@example.com",
    organizationName: 'A & B <img src="x">\r\nStudio',
    inviteUrl: "https://app.example.com/accept-invitation/1?a=1&b=2",
  });
  const [message] = send.mock.calls[0];
  expect(message.to).toBe("ada@example.com");
  expect(message.from).toEqual({
    email: "notify@t.openseo.so",
    name: "OpenSEO",
  });
  expect(message.subject).toBe(
    'You’re invited to join A & B <img src="x"> Studio on OpenSEO',
  );
  expect(message.html).toContain("A &amp; B &lt;img src=&quot;x&quot;&gt;");
  expect(message.text).toContain(
    "https://app.example.com/accept-invitation/1?a=1&b=2",
  );
  expect(message.html).toContain(
    'href="https://app.example.com/accept-invitation/1?a=1&amp;b=2"',
  );
});

it("doesn’t pass the recipient through to error logs", async () => {
  const email = "ada@example.com";
  send.mockRejectedValueOnce(
    Object.assign(new Error(`${email} is blocked`), {
      code: "E_RECIPIENT_SUPPRESSED",
    }),
  );
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(
    sendAccountDeletionScheduledEmail({ email, deletionDate: "January 5" }),
  ).rejects.toThrow("Cloudflare email send failed (E_RECIPIENT_SUPPRESSED)");
  expect(JSON.stringify(log.mock.calls)).not.toContain(email);
});
