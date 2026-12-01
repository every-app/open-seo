import type { ReactNode } from "react";

/**
 * One numbered step, inside an `<ol className="o-ws-steps">`. The list
 * counts the steps, so the number is not passed in.
 */
export function Step({
  title,
  done = false,
  children,
}: {
  title: ReactNode;
  done?: boolean;
  children?: ReactNode;
}) {
  return (
    <li data-done={done ? "" : undefined}>
      <div className="o-ws-step">
        <p className="o-ws-step-title">{title}</p>
        {children}
      </div>
    </li>
  );
}
