import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { ArrowUpRightIcon } from "@phosphor-icons/react";
import { Btn, GlassDialog, Seg } from "@/client/components/optic";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { CommandBlock } from "@/client/features/help/SecretHelpPage";
import { Step } from "@/client/features/every-app/Step";
import { Note, Row, Section } from "@/client/features/settings/optic/layout";
import { hasOrgPermission } from "@/lib/org-permissions";
import {
  MovePhase,
  runMove,
  type MoveState,
} from "@/client/features/every-app/runEveryAppMove";
import { parseTransferCode } from "@/shared/every-app-transfer";

enum GatewayPath {
  SetUp = "set-up",
  Existing = "existing",
}

/** Settings → Move to Every App, on self-hosted installs, for owners. */
export function MoveToEveryAppSettings() {
  const { data: organization, isPending } = useQuery(
    organizationContextQueryOptions(),
  );
  const [open, setOpen] = useState(false);
  // Self-hosted installs nearly always run as the owner, so the section holds
  // its place while the role loads instead of pushing the page down after.
  if (
    !isPending &&
    (!organization ||
      !hasOrgPermission(organization.role, { organization: ["delete"] }))
  ) {
    return null;
  }
  return (
    <Section title="Every App">
      <Row
        label="Move to Every App"
        description={
          <>
            Get team sign-in and all your apps in one place. Every project,
            history and chat moves over intact.{" "}
            <a
              className="o-ws-link"
              href="https://everyapp.com/docs/apps/openseo"
              target="_blank"
              rel="noreferrer"
            >
              About Every App
              <ArrowUpRightIcon aria-hidden />
            </a>
          </>
        }
      >
        <Btn size="sm" disabled={isPending} onClick={() => setOpen(true)}>
          Move to Every App
        </Btn>
      </Row>
      {open ? <MoveDialog onClose={() => setOpen(false)} /> : null}
    </Section>
  );
}

function MoveDialog({ onClose }: { onClose: () => void }) {
  const [path, setPath] = useState(GatewayPath.SetUp);
  const [state, setState] = useState<MoveState>({ status: "idle" });
  const stopped = useRef(false);
  const moving = state.status === "moving";

  const close = () => {
    stopped.current = true;
    onClose();
  };

  return (
    <GlassDialog
      title="Move to Every App"
      description="Copies your projects and their history to OpenSEO on your Gateway. Nothing is removed here."
      // A click outside or Escape mustn't stop a move halfway.
      busy={moving}
      onClose={close}
      size="lg"
    >
      {state.status === "moving" ? (
        <MoveProgress state={state} />
      ) : state.status === "done" ? (
        <MoveDone origin={state.origin} />
      ) : (
        <>
          <div className="o-ws-fields">
            <p>Do you already have an Every App Gateway?</p>
            <Seg
              label="Gateway"
              block
              value={path}
              onChange={setPath}
              options={[
                { value: GatewayPath.SetUp, label: "Set up my Gateway" },
                { value: GatewayPath.Existing, label: "I have a Gateway" },
              ]}
            />
          </div>
          {path === GatewayPath.SetUp ? (
            <GatewaySetupSteps onReady={() => setPath(GatewayPath.Existing)} />
          ) : (
            <MoveSteps
              failure={state.status === "failed" ? state.message : null}
              onMove={(code) => {
                stopped.current = false;
                void runMove(code, setState, stopped);
              }}
            />
          )}
        </>
      )}
      <div className="o-dialog-actions">
        <Btn
          variant={state.status === "done" ? "primary" : "quiet"}
          onClick={close}
        >
          {state.status === "done" ? "Done" : moving ? "Stop" : "Cancel"}
        </Btn>
      </div>
    </GlassDialog>
  );
}

function GatewaySetupSteps({ onReady }: { onReady: () => void }) {
  return (
    <ol className="o-ws-steps">
      <Step title="Get Every App">
        <CommandBlock command="npm install -g everyapp@latest" />
      </Step>
      <Step title="Create your Gateway">
        <CommandBlock command="everyapp setup" />
        <p>
          Needs{" "}
          <a
            className="o-ws-link"
            href="https://dash.cloudflare.com/"
            target="_blank"
            rel="noreferrer"
          >
            Cloudflare Workers Paid
          </a>{" "}
          and a domain on Cloudflare DNS.
        </p>
      </Step>
      <Step title="Come back here">
        <Btn size="sm" className="o-ws-fit" onClick={onReady}>
          My Gateway is ready
        </Btn>
      </Step>
    </ol>
  );
}

function MoveSteps({
  failure,
  onMove,
}: {
  failure: string | null;
  onMove: (code: string) => void;
}) {
  const inputId = useId();
  const [code, setCode] = useState("");
  const codeIsValid = parseTransferCode(code) !== null;

  return (
    <ol className="o-ws-steps">
      <Step title="Install OpenSEO on your Gateway">
        <CommandBlock command="everyapp install https://github.com/every-app/open-seo" />
      </Step>
      <Step title="Make a transfer code">
        <p>
          In OpenSEO on your Gateway, open Settings and click Import from
          self-hosted OpenSEO.
        </p>
      </Step>
      <Step title={<label htmlFor={inputId}>Paste the code here</label>}>
        <form
          className="o-ws-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (codeIsValid) onMove(code);
          }}
        >
          <input
            id={inputId}
            className="o-input"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="https://openseo.yourdomain.com#…"
            autoComplete="off"
            spellCheck={false}
            data-ph-mask
          />
          <Btn type="submit" variant="primary" disabled={!codeIsValid}>
            Move my data
          </Btn>
        </form>
        {failure ? <Note tone="bad">{failure}</Note> : null}
      </Step>
    </ol>
  );
}

const PHASE_LABELS: Record<MovePhase, string> = {
  [MovePhase.Data]: "Moving projects and history",
  [MovePhase.Chats]: "Moving Sam chats",
  [MovePhase.Files]: "Moving audit and export files",
};

function MoveProgress({
  state,
}: {
  state: Extract<MoveState, { status: "moving" }>;
}) {
  const files = state.phase === MovePhase.Files;
  const share = files
    ? null
    : Math.min(state.done / Math.max(state.total, 1), 1) * 100;
  return (
    <div className="o-ws-progress-block">
      <div className="o-ws-progress-head">
        <span>{PHASE_LABELS[state.phase]}</span>
        {files ? (
          <span className="o-ws-faint o-tnum">
            {state.done.toLocaleString()} files
          </span>
        ) : null}
      </div>
      <div
        className="o-ws-meter"
        role="progressbar"
        aria-label={PHASE_LABELS[state.phase]}
        aria-valuemin={0}
        aria-valuemax={files ? undefined : 100}
        aria-valuenow={share ?? undefined}
        data-indeterminate={files ? "" : undefined}
      >
        <i style={share == null ? undefined : { width: `${share}%` }} />
      </div>
      <p className="o-ws-faint">Keep this page open until it finishes.</p>
    </div>
  );
}

function MoveDone({ origin }: { origin: string }) {
  return (
    <div className="o-ws-fields">
      <Note tone="ok">Your data is on Every App.</Note>
      <ul className="o-ws-bullets">
        <li>
          Everyone connects Google again there for Search Console and Analytics.
        </li>
        <li>
          This install still runs scheduled checks. Turn it off once you're
          happy with the move, or they'll run twice.
        </li>
      </ul>
      <a className="o-ws-link" href={origin} target="_blank" rel="noreferrer">
        Open OpenSEO on your Gateway
        <ArrowUpRightIcon aria-hidden />
      </a>
    </div>
  );
}
