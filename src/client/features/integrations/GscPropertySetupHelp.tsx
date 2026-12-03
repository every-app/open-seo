import { Btn } from "@/client/components/optic";
import { Note } from "@/client/features/settings/optic/layout";
import type { GooglePickerAccount } from "./GooglePropertyPicker";

export function GscPropertySetupHelp({
  accounts,
  loading,
  busy,
  linking,
  onRetry,
  onReconnect,
}: {
  accounts: GooglePickerAccount[];
  loading: boolean;
  busy: boolean;
  linking: boolean;
  onRetry: () => void;
  onReconnect: () => void;
}) {
  return (
    <>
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
      <div className="flex flex-wrap gap-2">
        <Btn
          variant="secondary"
          size="sm"
          onClick={onRetry}
          disabled={loading || busy}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </Btn>
        <Btn
          variant="quiet"
          size="sm"
          onClick={onReconnect}
          disabled={loading || busy}
          pending={linking}
        >
          {linking ? "Opening Google…" : "Use a different Google account"}
        </Btn>
      </div>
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
