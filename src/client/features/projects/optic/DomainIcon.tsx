import { useState } from "react";

/** A site's favicon over its first letter, which shows if the icon can't load. */
export function DomainIcon({
  domain,
  name,
}: {
  domain: string | null;
  name: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="o-favi" aria-hidden>
      {(domain || name).charAt(0)}
      {failed || !domain ? null : (
        <img
          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          onLoad={(event) => {
            // Unknown sites come back as a 16px globe; keep the letter.
            if (event.currentTarget.naturalWidth <= 16) setFailed(true);
          }}
        />
      )}
    </span>
  );
}
