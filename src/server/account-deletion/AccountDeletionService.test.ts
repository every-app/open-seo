import { waitUntil } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDeletionService } from "./AccountDeletionService";

const {
  sendEmailMock,
  captureEventMock,
  captureErrorMock,
  listOrganizationsMock,
  createRequestMock,
  autumnMock,
} = vi.hoisted(() => ({
  sendEmailMock: vi.fn(),
  captureEventMock: vi.fn(),
  captureErrorMock: vi.fn(),
  listOrganizationsMock: vi.fn(),
  createRequestMock: vi.fn(),
  autumnMock: {
    customers: { get: vi.fn() },
    invoices: { list: vi.fn(), void: vi.fn() },
    billing: { update: vi.fn() },
  },
}));

vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  getAuth: () => ({
    api: { getSession: async () => ({ session: { createdAt: new Date() } }) },
  }),
}));
vi.mock("@/server/email/transactional", () => ({
  sendAccountDeletionScheduledEmail: sendEmailMock,
}));
vi.mock("@/server/lib/posthog", () => ({
  captureServerEvent: captureEventMock,
  captureServerError: captureErrorMock,
}));
vi.mock("@/server/billing/autumn", () => ({ autumn: autumnMock }));
vi.mock("./AccountDeletionRepository", () => ({
  AccountDeletionRepository: {
    getRequest: async () => null,
    listOrganizations: listOrganizationsMock,
    createRequest: createRequestMock,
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
    listOrganizationsMock.mockResolvedValue([]);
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

type Invoice = {
  customerId: string;
  status: string;
  planIds: string[];
  createdAt: number;
};

const unpaid: Invoice = {
  customerId: "solo",
  status: "open",
  planIds: ["base-plan"],
  createdAt: 2,
};
const plan = { planId: "base-plan", pastDue: true, canceledAt: null };
const useCustomer = (subscription: object) =>
  autumnMock.customers.get.mockResolvedValue({
    flags: { paid_plan: { planId: "base-plan" } },
    subscriptions: [subscription],
  });
const endsNow = {
  customerId: "solo",
  planId: "base-plan",
  cancelAction: "cancel_immediately",
  prorationBehavior: "none",
};
const endsWithItsPeriod = {
  customerId: "solo",
  planId: "base-plan",
  cancelAction: "cancel_end_of_cycle",
};

describe("unpaid invoices", () => {
  let invoices: Record<string, Invoice>;
  let paidBeforeVoid: string | null;

  // Autumn lists by customer and refuses to void a paid invoice.
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmailMock.mockResolvedValue(undefined);
    captureEventMock.mockResolvedValue(undefined);
    captureErrorMock.mockResolvedValue(undefined);
    listOrganizationsMock.mockResolvedValue([
      { id: "solo", name: "Solo", role: "owner", memberCount: 1 },
      { id: "shared", name: "Shared", role: "member", memberCount: 2 },
    ]);
    useCustomer(plan);
    invoices = { renewal: { ...unpaid } };
    paidBeforeVoid = null;
    autumnMock.invoices.list.mockImplementation(
      async ({ customerId }: { customerId: string }) => ({
        list: Object.entries(invoices)
          .map(([id, invoice]) => ({ id, ...invoice }))
          .filter((invoice) => invoice.customerId === customerId),
      }),
    );
    autumnMock.invoices.void.mockImplementation(
      async ({ invoiceId }: { invoiceId: string }) => {
        if (invoiceId === paidBeforeVoid) {
          throw Object.assign(new Error("400"), {
            body: `{"message":"Invoice ${invoiceId} is paid; only draft, open or uncollectible invoices can be voided"}`,
          });
        }
        invoices[invoiceId].status = "void";
      },
    );
  });

  it.each([
    ["renews", null],
    ["was already canceled", 1_000],
  ])(
    "voids the failed renewal and ends the unpaid plan when it %s",
    async (_name, canceledAt) => {
      useCustomer({ ...plan, canceledAt });
      await AccountDeletionService.requestDeletion(request);
      expect(invoices.renewal.status).toBe("void");
      expect(autumnMock.billing.update).toHaveBeenCalledExactlyOnceWith(
        endsNow,
      );
      expect(createRequestMock).toHaveBeenCalledOnce();
    },
  );

  it("leaves paid and top-up invoices, and workspaces that stay, alone", async () => {
    invoices = {
      renewal: { ...unpaid },
      paid: { ...unpaid, status: "paid", createdAt: 1 },
      topUp: { ...unpaid, planIds: ["credit-top-up"], createdAt: 3 },
      shared: { ...unpaid, customerId: "shared" },
    };
    await AccountDeletionService.requestDeletion(request);
    expect(autumnMock.invoices.void).toHaveBeenCalledExactlyOnceWith({
      invoiceId: "renewal",
    });
  });

  it("keeps a month that gets paid before the void, even with an older unpaid one", async () => {
    invoices = {
      renewal: { ...unpaid },
      older: { ...unpaid, createdAt: 1 },
    };
    paidBeforeVoid = "renewal";
    await AccountDeletionService.requestDeletion(request);
    expect(invoices.older.status).toBe("void");
    expect(autumnMock.billing.update).toHaveBeenCalledExactlyOnceWith(
      endsWithItsPeriod,
    );
    expect(captureErrorMock).not.toHaveBeenCalled();
  });

  it("still ends the unpaid plan when a first try voided the invoice but couldn't cancel", async () => {
    autumnMock.billing.update.mockRejectedValueOnce(new Error("Autumn 500"));
    await expect(
      AccountDeletionService.requestDeletion(request),
    ).rejects.toThrow("Autumn 500");
    expect(createRequestMock).not.toHaveBeenCalled();

    useCustomer({ ...plan, pastDue: false });
    await AccountDeletionService.requestDeletion(request);
    expect(autumnMock.billing.update).toHaveBeenLastCalledWith(endsNow);
    expect(createRequestMock).toHaveBeenCalledOnce();
  });

  it.each([
    ["a void", autumnMock.invoices.void, endsNow],
    ["the invoice list", autumnMock.invoices.list, endsWithItsPeriod],
  ])(
    "schedules the deletion and reports it when %s fails",
    async (_name, call, cancellation) => {
      const error = new Error("Autumn 500");
      call.mockRejectedValueOnce(error);
      invoices.older = { ...unpaid, createdAt: 1 };
      await AccountDeletionService.requestDeletion(request);
      expect(createRequestMock).toHaveBeenCalledOnce();
      expect(autumnMock.billing.update).toHaveBeenCalledExactlyOnceWith(
        cancellation,
      );
      expect(captureErrorMock).toHaveBeenCalledExactlyOnceWith(error, {
        source: "account_deletion_billing",
        customer_id: "solo",
      });
      // One failed void doesn't leave the others open.
      if (call === autumnMock.invoices.void) {
        expect(invoices.older.status).toBe("void");
      }
    },
  );
});
