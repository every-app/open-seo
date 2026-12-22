import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useEffect } from "react";
import { SIGNUP_URL } from "@/components/landing-page";
import { PrivacyChoicesLink } from "@/components/privacy-choices";

/**
 * Layout for paid-traffic landing pages. No site navigation: each page brings
 * its own header, and the only way out is the page's own calls to action.
 */
export const Route = createFileRoute("/_campaign")({
  head: () => ({
    meta: [{ name: "robots", content: "noindex" }],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap",
      },
    ],
  }),
  component: CampaignLayout,
});

function CampaignLayout() {
  useTrackSignupClicks();

  return (
    <div className="itc itc-campaign">
      <Outlet />

      <footer className="itc-campaign-footer itc-caption itc-subtle">
        <div className="itc-container">
          <p style={{ margin: 0 }}>© 2026 Every App, Inc.</p>
          <nav aria-label="Legal">
            {/* The only links that leave the page besides sign-up. The pixel
                can load here, and Meta's Business Tools Terms want every page
                it runs on to link to how it's used and how to opt out. Terms
                are agreed to on the sign-up page. */}
            <a href="/privacy">Privacy</a>
            <PrivacyChoicesLink />
          </nav>
        </div>
      </footer>
    </div>
  );
}

// The site-wide signup link handler carries any allowed campaign tags.
function useTrackSignupClicks() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>(
        `a[href^="${SIGNUP_URL}"]`,
      );
      if (!link) return;
      // Cookieless, like the rest of the site's visit statistics.
      const plausible: unknown = Reflect.get(window, "plausible");
      if (typeof plausible === "function") plausible("Start trial click");
    };
    document.addEventListener("click", onClick, { capture: true });
    return () =>
      document.removeEventListener("click", onClick, { capture: true });
  }, []);
}
