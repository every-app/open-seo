import { useEffect, useState } from "react";

// ChatGPT adds utm_source=chatgpt.com to the links it opens. The tab keeps the
// flag, so pages the visitor moves to or reloads still count as the visit.
const CHATGPT_VISIT_KEY = "openseo:chatgpt-visit";

/** Whether this tab was opened from a link in ChatGPT. */
export function useChatGptVisit() {
  const [visit, setVisit] = useState(false);
  useEffect(() => {
    const fromChatGpt =
      new URLSearchParams(window.location.search).get("utm_source") ===
      "chatgpt.com";
    try {
      if (fromChatGpt) sessionStorage.setItem(CHATGPT_VISIT_KEY, "1");
      setVisit(sessionStorage.getItem(CHATGPT_VISIT_KEY) !== null);
    } catch {
      // Storage blocked: only the page ChatGPT opened counts.
      setVisit(fromChatGpt);
    }
  }, []);
  return visit;
}
