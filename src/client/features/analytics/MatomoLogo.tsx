import type { SVGProps } from "react";

/** A simple Matomo-style mark (a rising line chart). Single-color, so it follows the theme. */
export function MatomoLogo({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...props}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 18 9.5 8l5 6L21 5" />
    </svg>
  );
}
