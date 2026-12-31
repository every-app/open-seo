import { AccountDeletionRepository } from "@/server/account-deletion/AccountDeletionRepository";
import { AccountDeletionService } from "@/server/account-deletion/AccountDeletionService";
import { cancelDeletionRequest } from "@/server/account-deletion/cancelDeletionRequest";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { autumn } from "@/server/billing/autumn";
import { errorBodyIncludes } from "@/server/billing/autumnErrors";
import { readAutoReload } from "@/server/billing/auto-reload-status";
import {
  hasTransactionalEmail,
  sendAccountKeptEmail,
} from "@/server/email/transactional";
import { AppError } from "@/server/lib/errors";
import { captureServerError } from "@/server/lib/posthog";
import { StaffAccountRepository } from "./StaffAccountRepository";

async function requireUser(userId: string) {
  const user = await StaffAccountRepository.getUserById(userId);
  if (!user) throw new AppError("NOT_FOUND", "This account doesn't exist.");
  return user;
}

const toIso = (epochMs: number | null | undefined) =>
  epochMs ? new Date(epochMs).toISOString() : null;

async function readBilling(organizationId: string) {
  let customer;
  try {
    customer = await autumn.customers.get({ customerId: organizationId });
  } catch (error) {
    if (errorBodyIncludes(error, "customer_not_found")) return null;
    throw error;
  }
  return {
    plans: customer.subscriptions.map((subscription) => ({
      planId: subscription.planId,
      status: subscription.status,
      pastDue: subscription.pastDue,
      canceledAt: toIso(subscription.canceledAt),
      periodEnd: toIso(subscription.currentPeriodEnd),
    })),
    autoReload: readAutoReload(customer)?.enabled ?? false,
  };
}

async function findByEmail(email: string) {
  const user = await StaffAccountRepository.getUserByEmail(email);
  if (!user) {
    throw new AppError("NOT_FOUND", "No account signs in with this email.");
  }
  return describe(user);
}

const read = async (userId: string) => describe(await requireUser(userId));

async function describe(user: Awaited<ReturnType<typeof requireUser>>) {
  const [signInMethods, pendingDeletion, organizations] = await Promise.all([
    StaffAccountRepository.listSignInMethods(user.id),
    AccountDeletionRepository.getRequest(user.id),
    AccountDeletionRepository.listOrganizations(user.id),
  ]);
  return {
    user: { ...user, createdAt: user.createdAt.toISOString(), signInMethods },
    pendingDeletion,
    workspaces: await Promise.all(
      organizations.map(async (organization) => ({
        ...organization,
        owner:
          (await AuthRepository.getOrganizationOwner(organization.id))?.email ??
          null,
        projects: await AccountDeletionRepository.listProjects([
          organization.id,
        ]),
        billing: await readBilling(organization.id),
      })),
    ),
  };
}

/** Undoes a pending deletion. What the request ended stays ended: sessions,
 *  API keys, AI connections, plan renewal and auto-reload. Says whether the
 *  person got the email that "Keep my account" sends; without it, staff have
 *  to tell them. */
async function restore(input: {
  staff: string;
  userId: string;
  requestedAt: string;
}) {
  const user = await requireUser(input.userId);
  const request = await AccountDeletionRepository.getRequest(user.id);
  if (request?.requestedAt !== input.requestedAt) {
    throw new AppError(
      "CONFLICT",
      "The deletion request you saw is gone or was replaced. Check the account as it is now.",
    );
  }
  console.log(`[staff] ${input.staff} is restoring ${user.id}`);
  const restored = await cancelDeletionRequest(input);
  if (!restored) {
    throw new AppError(
      "CONFLICT",
      "Too late: the deletion is under an hour away or was already tried.",
    );
  }
  console.log(`[staff] ${input.staff} restored ${user.id}`);
  if (!hasTransactionalEmail()) return { emailed: false };
  try {
    await sendAccountKeptEmail(user.email);
    return { emailed: true };
  } catch (error) {
    // The account is already restored; a failed email must not undo that.
    console.error(`[staff] the restored email to ${user.id} failed`);
    await captureServerError(error, { source: "account_deletion_email" });
    return { emailed: false };
  }
}

/** What Settings → Delete account does, for someone who asked us by email.
 *  The same 14-day wait and the same email to them. An AI client also gives
 *  the `email`, so a mixed-up id can't delete someone else's account. */
async function scheduleDeletion(input: {
  staff: string;
  userId: string;
  email?: string;
}) {
  const user = await requireUser(input.userId);
  if (
    input.email !== undefined &&
    input.email.toLowerCase() !== user.email.toLowerCase()
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This account signs in with another email. Nothing was deleted.",
    );
  }
  // Before the first change, so a deletion that fails halfway has a name too.
  console.log(`[staff] ${input.staff} is deleting ${user.id}`);
  const { deleteAfter } = await AccountDeletionService.scheduleDeletion({
    userId: user.id,
    userEmail: user.email,
  });
  console.log(`[staff] ${input.staff} scheduled the deletion of ${user.id}`);
  return { deleteAfter };
}

export const StaffAccountService = {
  findByEmail,
  read,
  restore,
  scheduleDeletion,
};
