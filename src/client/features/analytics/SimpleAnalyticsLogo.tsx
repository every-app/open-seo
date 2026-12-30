import type { SVGProps } from "react";

export function SimpleAnalyticsLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <path
        fill="#ff4f64"
        d="M1 14h4v7H1zm6-6h4v13H7zm6 3h4v10h-4zm6-8h4v18h-4z"
      />
    </svg>
  );
}
