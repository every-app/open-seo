import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Step } from "@/client/features/every-app/Step";
import { Btn, CopyButton, GlassDialog } from "@/client/components/optic";
import { Note, Row } from "@/client/features/settings/optic/layout";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { hasOrgPermission } from "@/lib/org-permissions";
import { createEveryAppTransferCode } from "@/serverFunctions/everyAppTransfer";
import { version } from "../../../../package.json";

/**
 * The Import from self-hosted OpenSEO row in Settings → Every App, for owners
 * and admins: the transfer code a self-hosted OpenSEO pastes into its Move to
 * Every App dialog.
 */
export function ImportFromSelfHosted() {
  const { data: organization } = useQuery(organizationContextQueryOptions());
  const [open, setOpen] = useState(false);
  if (
    !organization ||
    !hasOrgPermission(organization.role, { organization: ["update"] })
  ) {
    return null;
  }
  return (
    <Row
      label="Import from self-hosted OpenSEO"
      description="Bring over the projects, history and chats from an OpenSEO you host yourself."
    >
      <Btn size="sm" onClick={() => setOpen(true)}>
        Import
      </Btn>
      {open ? <ImportDialog onClose={() => setOpen(false)} /> : null}
    </Row>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const createCode = useMutation({
    mutationFn: () => createEveryAppTransferCode(),
  });
  const code = createCode.data?.code;
  // The server makes no code while another move is still sending.
  const moveRunning = createCode.data === null;
  return (
    <GlassDialog
      title="Import from self-hosted OpenSEO"
      description="Copies its projects and their history here."
      onClose={onClose}
    >
      <ol className="o-ws-steps">
        <Step title={`Update your self-hosted OpenSEO to v${version}`} />
        <Step title="Create a transfer code" done={Boolean(code)}>
          {code ? (
            <>
              <div className="o-ws-cmd">
                <pre data-ph-mask>
                  <code>{code}</code>
                </pre>
                <CopyButton
                  value={code}
                  successMessage="Transfer code copied"
                  label="Copy transfer code"
                  variant="quiet"
                  iconOnly
                />
              </div>
              <p>Works once, for 24 hours.</p>
            </>
          ) : (
            <Btn
              size="sm"
              className="o-ws-fit"
              pending={createCode.isPending}
              onClick={() => createCode.mutate()}
            >
              Create code
            </Btn>
          )}
          {moveRunning ? (
            <Note tone="bad">
              A move is already running. Try again once it finishes.
            </Note>
          ) : null}
          {createCode.isError ? (
            <Note tone="bad">{getStandardErrorMessage(createCode.error)}</Note>
          ) : null}
        </Step>
        <Step title="Paste it in your self-hosted OpenSEO">
          <p>Settings → Move to Every App → I have a Gateway</p>
        </Step>
      </ol>
      <div className="o-dialog-actions">
        <Btn variant={code ? "primary" : "quiet"} onClick={onClose}>
          {code ? "Done" : "Cancel"}
        </Btn>
      </div>
    </GlassDialog>
  );
}
