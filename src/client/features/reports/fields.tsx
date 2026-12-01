import type { ComponentProps, ComponentType, ReactNode } from "react";
import { cn } from "cn";
import { fmtInt } from "@/client/components/optic";

/**
 * One field of a long form: the label on the left of its row with an optional
 * meta note on the right (who last changed it), the control, and a foot line
 * 10px under the control, aligned with its text: the hint, or the error in its
 * place, and a character count once the value nears its limit.
 */
export function Field({
  id,
  label,
  meta,
  hint,
  error,
  count,
  className,
  children,
}: {
  /** The control's id. The hint is `${id}-hint`; point aria-describedby at it. */
  id: string;
  label: ReactNode;
  meta?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  count?: { value: number; max: number };
  className?: string;
  children: ReactNode;
}) {
  const showCount = count && count.value >= count.max * 0.8;
  return (
    <div
      className={cn("o-fld", className)}
      data-invalid={error ? "" : undefined}
    >
      <div className="o-fld-head">
        <label htmlFor={id}>{label}</label>
        {meta ? <span className="o-fld-meta">{meta}</span> : null}
      </div>
      {children}
      {hint || error || showCount ? (
        <div className="o-fld-foot">
          <span
            id={`${id}-hint`}
            className={error ? "o-fld-error" : undefined}
            role={error ? "alert" : undefined}
          >
            {error ?? hint}
          </span>
          {showCount ? (
            <span
              className="o-fld-count"
              data-full={count.value >= count.max ? "" : undefined}
            >
              {fmtInt(count.value)} / {fmtInt(count.max)}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A one-line text input in the glass well. */
export function TextInput({
  icon: Icon,
  className,
  ...props
}: ComponentProps<"input"> & {
  icon?: ComponentType<{ "aria-hidden"?: boolean }>;
}) {
  return (
    <span className={cn("o-input", className)}>
      {Icon ? <Icon aria-hidden /> : null}
      <input type="text" {...props} />
    </span>
  );
}

/** A text area that grows with its text, so a long section reads without an inner scroll. */
export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn("o-textarea", className)} {...props} />;
}
