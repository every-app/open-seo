import { useState } from "react";

type Status = "loading" | "loaded" | "failed";

/**
 * A site's favicon. Its first letter (or `letter`) stands in while the icon
 * loads and when there is none; once the icon loads, the letter and its tile go.
 */
export function Favicon({
  domain,
  letter,
}: {
  domain: string;
  letter?: string;
}) {
  const host = domain
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .replace(/^www\./, "");
  const [status, setStatus] = useState<Status>(host ? "loading" : "failed");
  return (
    <span
      className="o-favi"
      data-loaded={status === "loaded" ? "" : undefined}
      aria-hidden
    >
      {status === "loaded" ? null : (letter ?? host.charAt(0))}
      {status === "failed" ? null : (
        <img
          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`}
          alt=""
          loading="lazy"
          onError={() => setStatus("failed")}
          onLoad={(event) =>
            // The service answers unknown sites with a 16px globe; keep the letter.
            setStatus(
              event.currentTarget.naturalWidth <= 16 ? "failed" : "loaded",
            )
          }
        />
      )}
    </span>
  );
}
