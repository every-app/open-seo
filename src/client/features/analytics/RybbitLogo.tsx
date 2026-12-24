import type { SVGProps } from "react";

/** Rybbit's frog mark, from its brand assets. Single-color, so it follows the theme. */
export function RybbitLogo({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 -44.9 263.33 263.33"
      fill="currentColor"
      className={className}
      {...props}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M181.28 171.2 227.21 123.96 261.15 171.2Z" />
      <path d="M261.15,89.05L206.64,2.33l-33.22,17.75-34.61-7.4c2.88,5.56,4.56,12.11,4.56,19.15,0,20.03-13.46,36.26-30.06,36.26-13.66,0-25.17-11-28.83-26.06l-39.92,71.46L2.18,94.19l22.66,77.01h55.81l22.28-54.01v54.01h64.66l-49.95-82.15h143.51Z" />
      <ellipse cx="105.94" cy="28.62" rx="12.9" ry="18.88" />
    </svg>
  );
}
