import { z } from "zod";
import { MCP_ROUTE } from "@/server/mcp/context";
import { explain } from "./explain";
import { handleStaffMcpRequest } from "./staffMcp";
import { staffEmail } from "./staffAccess";
import { AccountPage, FindPage, staffPageResponse } from "./staffPages";
import { StaffAccountService } from "./StaffAccountService";

const ACCOUNT_PATH = /^\/accounts\/([\w-]+)(?:\/(restore|delete))?$/;

/** Everything our staff's own address answers: the pages, and /mcp, where an
 *  AI client can do the same. */
export async function handleStaffRequest(
  request: Request,
  env: unknown,
  ctx: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const staff = await staffEmail(request);
  if (!staff) {
    return new Response("Cloudflare Access didn't sign you in to this page.", {
      status: 403,
    });
  }
  // Browsers send Origin with every form and every cross-origin request.
  // Another site's page, one on app.openseo.so included, carries this person's
  // sign-in but not our origin. AI clients send none.
  const origin = request.headers.get("origin");
  if (url.pathname === MCP_ROUTE) {
    return origin !== null && origin !== url.origin
      ? new Response("This request came from another site.", { status: 403 })
      : handleStaffMcpRequest(staff, request, env, ctx);
  }

  const account = ACCOUNT_PATH.exec(url.pathname);
  if (url.pathname !== "/" && !account) return notFound();
  if (request.method === "GET") {
    if (account?.[2]) return notFound();
    return account
      ? showAccount(staff, account[1], {
          restored: url.searchParams.get("restored"),
        })
      : staffPageResponse(<FindPage staff={staff} />);
  }
  if (request.method !== "POST" || origin !== url.origin) return notFound();

  const form = await request.formData().catch(() => new FormData());
  if (!account) return find(staff, form);
  const [, userId, change] = account;
  return change
    ? changeAccount(staff, userId, change === "restore" ? form : null)
    : notFound();
}

const notFound = () => new Response("Not found", { status: 404 });

const seeOther = (location: string) =>
  new Response(null, { status: 303, headers: { Location: location } });

/** A form post, so the email stays out of the address and the request logs. */
async function find(staff: string, form: FormData) {
  const typed = form.get("email");
  const email = z
    .email()
    .safeParse(typeof typed === "string" ? typed.trim() : "");
  if (!email.success) {
    return staffPageResponse(
      <FindPage staff={staff} error="Type a full email address." />,
      400,
    );
  }
  try {
    const { user } = await StaffAccountService.findByEmail(email.data);
    return seeOther(`/accounts/${user.id}`);
  } catch (error) {
    const { message, status } = await explain(error, "find");
    return staffPageResponse(
      <FindPage staff={staff} email={email.data} error={message} />,
      status,
    );
  }
}

async function showAccount(
  staff: string,
  userId: string,
  shown: {
    restored?: string | null;
    error?: { message: string; status: number };
  },
) {
  try {
    const account = await StaffAccountService.read(userId);
    return staffPageResponse(
      <AccountPage
        staff={staff}
        account={account}
        restored={account.pendingDeletion ? null : shown.restored}
        error={shown.error?.message}
      />,
      shown.error?.status,
    );
  } catch (error) {
    const { message, status } = shown.error ?? (await explain(error, "read"));
    return staffPageResponse(
      <FindPage staff={staff} error={message} />,
      status,
    );
  }
}

/** `restore` is the form on the page the person clicked, which names the
 *  request they saw. Without it, this deletes. */
async function changeAccount(
  staff: string,
  userId: string,
  restore: FormData | null,
) {
  try {
    if (restore) {
      const { emailed } = await StaffAccountService.restore({
        staff,
        userId,
        requestedAt: z.string().catch("").parse(restore.get("requestedAt")),
      });
      return seeOther(
        `/accounts/${userId}?restored=${emailed ? "emailed" : "silent"}`,
      );
    }
    await StaffAccountService.scheduleDeletion({ staff, userId });
    return seeOther(`/accounts/${userId}`);
  } catch (error) {
    return showAccount(staff, userId, {
      error: await explain(error, restore ? "restore" : "delete"),
    });
  }
}
