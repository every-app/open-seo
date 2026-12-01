import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { resolveUrlHref } from "@/client/components/table/url";

/**
 * A result's page as a quiet link: the path in secondary ink, opening the
 * real URL in a new tab. Relative URLs resolve against the looked-up host.
 */
export function ResultUrl({
  value,
  label,
  domain,
}: {
  value: string | null | undefined;
  label: string;
  domain: string;
}) {
  const href = resolveUrlHref(value, domain);
  if (!value || !href) return <span className="o-nil">–</span>;
  return (
    <a
      className="o-dom-url"
      href={href}
      target="_blank"
      rel="noreferrer"
      title={href}
      onClick={(event) => event.stopPropagation()}
    >
      <span>{label}</span>
      <ArrowSquareOutIcon aria-hidden />
    </a>
  );
}
