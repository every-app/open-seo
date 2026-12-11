// Umami reports referrer domains ("www.google.com"); Plausible reports source
// names ("Google", "chatgpt.com"). One classifier reads both.
const AI_ASSISTANT =
  /chatgpt|openai|perplexity|gemini|copilot|claude\.ai|meta\.ai/;
const SEARCH_ENGINE =
  /^((www|m|search|cn)\.)?(google(\.[a-z]{2,3}){1,2}|bing\.com|duckduckgo\.com|([a-z]+\.)?yahoo\.[a-z.]+|ecosia\.org|yandex\.[a-z.]+|baidu\.com|brave\.com|qwant\.com|kagi\.com|startpage\.com)$|^(google|bing|duckduckgo|yahoo!?|ecosia|yandex|baidu|brave|qwant|kagi|startpage)$/;

export function classifySource(name: string): "search" | "ai" | null {
  const source = name.trim().toLowerCase();
  if (AI_ASSISTANT.test(source)) return "ai";
  return SEARCH_ENGINE.test(source) ? "search" : null;
}
