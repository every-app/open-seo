import { Btn, btnClass } from "@/client/components/optic";
import { Note } from "@/client/features/settings/optic/layout";
import type { GooglePickerAccount } from "./GooglePropertyPicker";

export function GscPropertySetupHelp({
  accounts,
}: {
  accounts: GooglePickerAccount[];
}) {
  return (
    <Note>
      <h2 className="font-medium">We couldn’t find your website</h2>
      <p className="break-words">
        We checked{" "}
        {accounts
          .map(
            (account) =>
              account.email ??
              `Google account · ${account.accountId.slice(-6)}`,
          )
          .join(", ")}
        .
      </p>
      <p>
        Add your site to Search Console, or ask whoever manages it to give
        {accounts.length === 1
          ? " this account"
          : " one of these accounts"}{" "}
        access.
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <a
          href="https://search.google.com/search-console"
          target="_blank"
          rel="noopener noreferrer"
          className="o-ws-link"
        >
          Open Search Console ↗
        </a>
        <a
          href="https://openseo.so/blogs/google-search-console-setup"
          target="_blank"
          rel="noopener noreferrer"
          className="o-ws-link"
        >
          Setup guide
        </a>
      </div>
    </Note>
  );
}

/**
 * With no website to choose, refreshing is the way forward, and switching
 * accounts the alternative. Viewers who can only manage accounts switch them
 * in the account list instead.
 */
export function GscSetupActions({
  busy,
  linking,
  manageAccountsUrl,
  canSwitchAccount,
  onRetry,
  onReconnect,
}: {
  busy: boolean;
  linking: boolean;
  /** Where the account is switched instead, behind Every App. */
  manageAccountsUrl: string | null;
  canSwitchAccount: boolean;
  onRetry: () => void;
  onReconnect: () => void;
}) {
  return (
    <>
      <Btn variant="primary" size="sm" onClick={onRetry} disabled={busy}>
        Refresh
      </Btn>
      {!canSwitchAccount ? null : manageAccountsUrl ? (
        <a
          href={manageAccountsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={btnClass("quiet", "sm")}
        >
          Use a different Google account ↗
        </a>
      ) : (
        <Btn
          variant="quiet"
          size="sm"
          onClick={onReconnect}
          disabled={busy}
          pending={linking}
        >
          {linking ? "Opening Google…" : "Use a different Google account"}
        </Btn>
      )}
    </>
  );
}

export function hasNoGscWebsites(
  accounts: GooglePickerAccount[],
  loading: boolean,
  error: boolean,
) {
  return (
    !loading &&
    !error &&
    accounts.length > 0 &&
    accounts.every(
      (account) =>
        !account.requiresReconnect &&
        !account.unavailable &&
        account.properties.length === 0,
    )
  );
}
