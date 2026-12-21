import { ConfirmAction } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

/** Confirms disconnecting a project from a Google product. */
export function GoogleDisconnectConfirm({
  open,
  name,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  name: string;
  pending: boolean;
  error?: unknown;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <ConfirmAction
      title={`Disconnect ${name}?`}
      confirmLabel="Disconnect"
      pending={pending}
      onClose={onClose}
      onConfirm={onConfirm}
      extra={
        error ? (
          <p role="alert" className="o-ws-hint o-ws-error">
            {getStandardErrorMessage(error)}
          </p>
        ) : null
      }
    >
      This project stops showing {name} data. Your Google account stays linked,
      so you can choose the property again any time.
    </ConfirmAction>
  );
}
