import { waitUntil } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDeletionService } from "./AccountDeletionService";

const { sendEmailMock, captureEventMock, captureErrorMock } = vi.hoisted(
  () => ({
    sendEmailMock: vi.fn(),
    captureEventMock: vi.fn(),
    captureErrorMock: vi.fn(),
  }),
);

vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  getAuth: () => ({
    api: { getSession: async () => ({ session: { createdAt: new Date() } }) },
  }),
}));
vi.mock("@/server/email/loops", () => ({
  sendAccountDeletionScheduledEmail: sendEmailMock,
}));
vi.mock("@/server/lib/posthog", () => ({
  captureServerEvent: captureEventMock,
  captureServerError: captureErrorMock,
}));
vi.mock("./AccountDeletionRepository", () => ({
  AccountDeletionRepository: {
    getRequest: async () => null,
    listOrganizations: async () => [],
    createRequest: vi.fn(),
  },
}));
vi.mock("@/server/auth/repositories/GuestAccountRepository", () => ({
  GuestAccountRepository: { listClaimedGuestUserIds: async () => [] },
}));
vi.mock("./storage", () => ({ deleteOauthGrants: vi.fn() }));

const request = {
  userId: "user_1",
  userEmail: "user@example.com",
  confirmEmail: "user@example.com",
  headers: new Headers(),
};
const neverSettles = () => new Promise<void>(() => {});

describe("requestDeletion", () => {
  beforeEach(() => {
    sendEmailMock.mockImplementation(neverSettles);
    captureEventMock.mockImplementation(neverSettles);
    captureErrorMock.mockImplementation(neverSettles);
  });

  it("schedules the deletion without waiting for the confirmation email or analytics", async () => {
    await expect(
      AccountDeletionService.requestDeletion(request),
    ).resolves.toHaveProperty("deleteAfter");
    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: request.userEmail }),
    );
    expect(captureEventMock).toHaveBeenCalledWith(
      expect.objectContaining({ event: "account_deletion:requested" }),
    );
    const handedOff = vi.mocked(waitUntil).mock.calls.map(([work]) => work);
    expect(handedOff).toHaveLength(2);
    expect(handedOff).toContain(captureEventMock.mock.results[0]?.value);
  });

  it("reports a failed scheduled-deletion email in the background", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmailMock.mockRejectedValue(new Error("Loops 500"));

    await expect(
      AccountDeletionService.requestDeletion(request),
    ).resolves.toHaveProperty("deleteAfter");
    await vi.waitFor(() => {
      expect(captureErrorMock).toHaveBeenCalledWith(expect.any(Error), {
        source: "account_deletion_email",
      });
    });
    expect(captureEventMock).toHaveBeenCalledWith(
      expect.objectContaining({ event: "account_deletion:requested" }),
    );
    const [emailWork, eventWork] = vi
      .mocked(waitUntil)
      .mock.calls.map(([work]) => work);
    expect(eventWork).toBe(captureEventMock.mock.results[0]?.value);
    await expect(
      Promise.race([emailWork, Promise.resolve("pending")]),
    ).resolves.toBe("pending");
  });
});
