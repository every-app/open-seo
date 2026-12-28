import { expect, it, vi } from "vitest";
import { sendAccountDeletionScheduledEmail } from "./loops";

vi.mock("cloudflare:workers", () => ({
  env: {
    LOOPS_API_KEY: "key",
    LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID: "deletion",
  },
}));

it("keeps the address out of the logs when an email fails", async () => {
  const email = "ada@example.com";
  vi.stubGlobal("fetch", async () =>
    Response.json({ message: `${email} is blocked` }, { status: 400 }),
  );
  const log = vi.spyOn(console, "error").mockImplementation(() => {});

  await expect(
    sendAccountDeletionScheduledEmail({ email, deletionDate: "January 5" }),
  ).rejects.toThrow("(400)");
  expect(log).toHaveBeenCalledOnce();
  expect(JSON.stringify(log.mock.calls)).not.toContain(email);
});
