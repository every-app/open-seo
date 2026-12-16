import { useState } from "react";

type Status = "loading" | "loaded" | "failed";

/**
 * A site's favicon. Its first letter (or `letter`) stands in while the icon
 * loads and when there is none; once the icon loads, the letter and its tile go.
 * `size` is the pixel size asked of the favicon service: 32 for 16px icons at
 * 2x; 64 for a large tile. Sites often serve a different icon at 64 (an app
 * icon, sometimes a wordmark), so small icons stay on 32.
 */
export function Favicon({
  domain,
  letter,
  size = 32,
}: {
  domain: string;
  letter?: string;
  size?: 32 | 64;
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
          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=${size}`}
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
