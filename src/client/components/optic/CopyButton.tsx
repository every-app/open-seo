import { useEffect, useRef, useState } from "react";
import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { toast } from "sonner";
import { copyText } from "@/client/lib/clipboard";
import { btnClass, type BtnSize, type BtnVariant } from "./Button";
import { Spinner } from "./controls";

/**
 * Puts text that is still being built on the clipboard. Safari only lets a
 * click write to the clipboard straight away, so the text goes in as a
 * promise when the browser supports that, and is awaited first otherwise.
 */
async function writeClipboard(text: Promise<string>) {
  if (typeof ClipboardItem === "function" && navigator.clipboard?.write) {
    const blob = text.then(
      (value) => new Blob([value], { type: "text/plain" }),
    );
    // A failed build surfaces through `text`; don't report it twice.
    blob.catch(() => undefined);
    await navigator.clipboard.write([
      new ClipboardItem({ "text/plain": blob }),
    ]);
    return;
  }
  await copyText(await text);
}

/**
 * Copies `value`: text, or a function that fetches it first ("Copy prompt",
 * "Copy URLs"). A check shows for two seconds. The label never changes, so
 * neither does the button's width. With `iconOnly`, `label` is the
 * accessible name.
 */
export function CopyButton({
  value,
  successMessage,
  label = "Copy",
  loadFailed = "Couldn't load the text to copy. Try again.",
  variant = "secondary",
  size = "sm",
  iconOnly = false,
  title,
  ariaLabel,
  onCopy,
  className,
}: {
  value: string | (() => Promise<string>);
  /** Omit the toast when it would cover nearby controls. The check still confirms the copy. */
  successMessage?: string;
  label?: string;
  /** The toast when fetching the text fails. */
  loadFailed?: string;
  variant?: BtnVariant;
  size?: BtnSize;
  iconOnly?: boolean;
  title?: string;
  ariaLabel?: string;
  onCopy?: () => void;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const run = async () => {
    if (state === "busy") return;
    clearTimeout(timer.current);
    // Text already in hand copies without a spinner.
    const building = typeof value === "string" ? null : value();
    if (building) setState("busy");
    try {
      if (building) await writeClipboard(building);
      else if (typeof value === "string") await copyText(value);
    } catch {
      // The clipboard can refuse before the text is built: wait for the
      // build to settle to say which one failed.
      const buildFailed = building
        ? await building.then(
            () => false,
            () => true,
          )
        : false;
      setState("idle");
      toast.error(buildFailed ? loadFailed : "Couldn't copy to the clipboard");
      return;
    }
    if (successMessage) toast.success(successMessage);
    setState("done");
    timer.current = setTimeout(() => setState("idle"), 2000);
    onCopy?.();
  };

  return (
    <>
      <button
        type="button"
        className={cn(
          btnClass(variant, size),
          iconOnly && "o-icon-btn",
          className,
        )}
        aria-busy={state === "busy" || undefined}
        aria-label={ariaLabel ?? (iconOnly ? label : undefined)}
        title={title ?? (iconOnly ? label : undefined)}
        onClick={() => void run()}
      >
        {state === "busy" ? (
          <Spinner size="xs" />
        ) : state === "done" ? (
          <CheckIcon aria-hidden />
        ) : (
          <CopyIcon aria-hidden />
        )}
        {iconOnly ? null : <span className="o-t">{label}</span>}
      </button>
      {!successMessage && (
        <span className="o-sr" role="status">
          {state === "done" ? "Copied" : null}
        </span>
      )}
    </>
  );
}
