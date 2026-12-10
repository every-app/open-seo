import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { getLinkGate, unlockLinkGate } from "@/lib/link-gate.functions";
import { postIdFromLink } from "@/lib/x-post-link";
import "@/components/landing-page.css";
import "@/components/link-gate.css";

/**
 * /r/<slug>: a link we put in an X post. It opens in X's in-app browser,
 * where the post stays docked over the bottom of the screen, so everything
 * sits at the top. Pasting the post's link sends the visitor on.
 * Config: docs/maintainers/link-gates.md.
 */
export const Route = createFileRoute("/r/$slug")({
  loader: ({ params }) => getLinkGate({ data: params.slug }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.title} - OpenSEO` : "OpenSEO" },
      { name: "robots", content: "noindex" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap",
      },
    ],
  }),
  component: LinkGatePage,
});

enum GateError {
  WrongLink = "That link doesn't work. Paste the link of the X post where you found this.",
  Failed = "Something went wrong. Try again.",
}

enum GateState {
  Waiting = "waiting",
  Checking = "checking",
  Unlocked = "unlocked",
}

function LinkGatePage() {
  const { slug } = Route.useParams();
  const { title, description } = Route.useLoaderData();
  const unlock = useServerFn(unlockLinkGate);
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState(GateState.Waiting);
  const [error, setError] = useState<GateError | null>(null);
  const [pasteByHand, setPasteByHand] = useState(false);

  async function tryLink(text: string) {
    setError(null);
    if (state !== GateState.Waiting || !text.trim()) return;
    if (!postIdFromLink(text)) {
      setError(GateError.WrongLink);
      return;
    }
    setState(GateState.Checking);
    let destination: string | null;
    try {
      destination = await unlock({ data: { slug, link: text } });
    } catch (cause) {
      setState(GateState.Waiting);
      setError(GateError.Failed);
      throw cause;
    }
    if (!destination) {
      setState(GateState.Waiting);
      setError(GateError.WrongLink);
      return;
    }
    setState(GateState.Unlocked);
    openDestination(slug, destination);
  }

  async function pasteFromClipboard() {
    // In-app browsers often refuse clipboard reads: then it's paste by hand.
    const text = await navigator.clipboard?.readText().catch(() => "");
    if (!text) {
      setPasteByHand(true);
      input.current?.focus();
      return;
    }
    if (input.current) input.current.value = text;
    await tryLink(text);
  }

  return (
    <main className="itc link-gate">
      <p className="link-gate-brand">OpenSEO</p>
      <h1 className="link-gate-title">{title}</h1>
      <p className="link-gate-description">{description}</p>

      <section className="itc-card link-gate-card" aria-live="polite">
        {state === GateState.Unlocked ? (
          <>
            <h2>Unlocked</h2>
            <p className="link-gate-lead">Opening the link…</p>
          </>
        ) : (
          <>
            <h2>The link is ready</h2>
            <p className="link-gate-lead">
              Copy the link of the X post where you found this and paste it
              here.
            </p>
            <ol className="link-gate-steps">
              <li>
                On the X post, tap Share <ShareIcon />
              </li>
              <li>Tap “Copy link”</li>
              <li>Come back and tap “Paste link”</li>
            </ol>
            <button
              type="button"
              className="itc-btn itc-btn-primary itc-btn-lg link-gate-paste"
              onClick={() => void pasteFromClipboard()}
              disabled={state === GateState.Checking}
            >
              Paste link
              <span aria-hidden="true">→</span>
            </button>
            {pasteByHand && (
              <p className="link-gate-hint">
                Press and hold in the field below, then tap “Paste”.
              </p>
            )}
            <input
              ref={input}
              className="link-gate-input"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="or paste the link here"
              aria-label="X post link"
              onPaste={(event) =>
                void tryLink(event.clipboardData.getData("text"))
              }
              onKeyDown={(event) => {
                if (event.key === "Enter")
                  void tryLink(event.currentTarget.value);
              }}
            />
            {error && (
              <p className="link-gate-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}

/**
 * Counts the unlock as a Plausible goal, then leaves. Plausible loads when
 * the browser is idle, so the redirect doesn't wait more than a second for it.
 */
function openDestination(slug: string, destination: string) {
  let left = false;
  const leave = () => {
    if (left) return;
    left = true;
    window.location.replace(destination);
  };
  const plausible: unknown = Reflect.get(window, "plausible");
  if (typeof plausible === "function") {
    plausible("Link unlocked", { props: { gate: slug }, callback: leave });
  }
  window.setTimeout(leave, 1000);
}

function ShareIcon() {
  return (
    <svg
      className="link-gate-share"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  );
}
