import { Btn } from "@/client/components/optic";

export function GoogleConnectedState({
  property,
  detail,
  email,
  onChange,
  onDisconnect,
  disconnecting,
  canManage,
  canManageAccounts,
  disabled,
}: {
  property: string;
  detail?: string | null;
  email?: string | null;
  onChange: () => void;
  onDisconnect: () => void;
  disconnecting: boolean;
  canManage: boolean;
  canManageAccounts: boolean;
  disabled: boolean;
}) {
  return (
    <>
      <div className="o-ws-gcard-prop">
        <p className="o-ws-gcard-prop-name">{property || detail}</p>
        {detail || email ? (
          <p className="o-ws-gcard-prop-meta">
            {detail ? (
              <span>ID {detail.replace(/^properties\//, "")}</span>
            ) : null}
            {email ? <span>{email}</span> : null}
          </p>
        ) : null}
      </div>
      {canManage || canManageAccounts ? (
        <fieldset
          disabled={disconnecting || disabled}
          className="o-ws-gcard-actions"
        >
          {canManage ? (
            <Btn
              variant="quiet"
              size="sm"
              className="o-ws-quiet-danger"
              pending={disconnecting}
              onClick={onDisconnect}
            >
              Disconnect project
            </Btn>
          ) : null}
          <Btn size="sm" onClick={onChange}>
            {canManage
              ? "Change property or account"
              : "Manage Google accounts"}
          </Btn>
        </fieldset>
      ) : null}
    </>
  );
}
