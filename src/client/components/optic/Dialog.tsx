import { useState, type ReactNode } from "react";
import { XIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { Btn, btnClass } from "./Button";

/**
 * The glass dialog: a title, an optional line under it, then the body. Render
 * it only while open. While `busy` (a save running), Escape and the backdrop
 * do nothing.
 *
 * A form puts its own `o-dialog-actions` row at the end of the body, so the
 * submit button sits inside the form. Otherwise pass `actions`, and the
 * dialog adds a footer: an optional `note` on the left (a cost, a count, a
 * hint), the buttons on the right. `closeButton` adds a corner ×, for a
 * dialog whose actions don't include a way out.
 */
export function GlassDialog({
  title,
  description,
  onClose,
  open = true,
  busy = false,
  size = "md",
  actions,
  note,
  closeButton = false,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  onClose: () => void;
  /** False hides it while its owner stays mounted, keeping the owner's state. */
  open?: boolean;
  busy?: boolean;
  /** 400, 460, 560 or 920px wide. */
  size?: "sm" | "md" | "lg" | "wide";
  actions?: ReactNode;
  note?: ReactNode;
  closeButton?: boolean;
  /** An area class, for a body that uses that area's styles. */
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn(
          "o-dialog",
          `o-dialog-${size}`,
          closeButton && "o-dialog-closable",
          className,
        )}
      >
        <div className="o-dialog-head">
          <DialogTitle className="o-dialog-title">{title}</DialogTitle>
          {description ? (
            <DialogDescription className="o-dialog-desc" render={<div />}>
              {description}
            </DialogDescription>
          ) : null}
        </div>
        {actions ? (
          <>
            {children ? <div className="o-dialog-main">{children}</div> : null}
            <footer className="o-dialog-foot">
              {note ? <div className="o-dialog-note">{note}</div> : null}
              <div className="o-dialog-actions">{actions}</div>
            </footer>
          </>
        ) : (
          children
        )}
        {/* After the content, so opening the dialog focuses its first action. */}
        {closeButton ? (
          <DialogClose
            disabled={busy}
            aria-label="Close"
            className={cn(btnClass("quiet", "sm"), "o-icon-btn o-dialog-x")}
          >
            <XIcon aria-hidden />
          </DialogClose>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The one confirmation for every destructive or costly action: a question,
 * what happens, Cancel and the action. With `typeToConfirm`, the action stays
 * off until that text is typed. Render it only while open; `onConfirm` does
 * not close it, so the caller closes it right away or when the mutation
 * settles. While `pending`, Cancel and Escape do nothing.
 */
export function ConfirmAction({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  pending = false,
  confirmDisabled = false,
  tone = "danger",
  typeToConfirm,
  typeLabel,
  className,
  children,
  extra,
}: {
  title: string;
  confirmLabel: string;
  /** Gets what was typed, when `typeToConfirm` asks for it. */
  onConfirm: (typed: string) => void;
  onClose: () => void;
  pending?: boolean;
  confirmDisabled?: boolean;
  tone?: "danger" | "default";
  /**
   * Text the person types to turn the action on (case-insensitive). An empty
   * string keeps the action off, for a value that hasn't loaded.
   */
  typeToConfirm?: string;
  typeLabel?: string;
  /** An area class, for an `extra` that uses that area's styles. */
  className?: string;
  /** What happens, in a sentence or two. */
  children?: ReactNode;
  /** Shown between the description and the buttons, e.g. a warning or a cost. */
  extra?: ReactNode;
}) {
  const [typed, setTyped] = useState("");
  const matches =
    typeToConfirm === undefined ||
    (typeToConfirm !== "" &&
      typed.trim().toLowerCase() === typeToConfirm.trim().toLowerCase());
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn("o-dialog o-confirm", className)}
      >
        <div className="o-dialog-head">
          <DialogTitle className="o-dialog-title">{title}</DialogTitle>
          {children ? (
            <DialogDescription className="o-dialog-desc" render={<div />}>
              {children}
            </DialogDescription>
          ) : null}
        </div>
        {extra}
        {typeToConfirm !== undefined ? (
          <label className="o-dialog-type">
            <span>{typeLabel ?? `Type ${typeToConfirm} to confirm`}</span>
            <input
              className="o-input"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={typeToConfirm}
              autoComplete="off"
              spellCheck={false}
              disabled={pending}
            />
          </label>
        ) : null}
        <div className="o-dialog-actions">
          <Btn variant="quiet" disabled={pending} onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            variant={tone === "danger" ? "destroy" : "primary"}
            pending={pending}
            disabled={confirmDisabled || !matches}
            onClick={() => onConfirm(typed)}
          >
            {confirmLabel}
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}
