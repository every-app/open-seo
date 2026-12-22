import { createElement, Fragment, type ReactNode } from "react";
import { ImageIcon } from "@phosphor-icons/react";
import { safeHttpUrl } from "@/shared/safe-url";

/** Everything that can be shown as itself. Anything else is shown as code. */
const TAGS = new Set(
  "a abbr article aside b blockquote br caption cite code dd del div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark ol p pre q s section small span strong sub sup table tbody td tfoot th thead time tr u ul".split(
    " ",
  ),
);
const VOID_TAGS = new Set(["br", "hr"]);
const TABLE_PARTS = new Set(["table", "thead", "tbody", "tfoot", "tr"]);
/** WordPress's marks around a block. One that ends in a slash is a whole block. */
const BLOCK_MARK = /^\s*\/?wp:.*[^/\s]\s*$/s;
/** Block settings that the tag itself shows. */
const SHOWN_SETTINGS = /\{"(level|ordered)":\w+\}/;

/** An element's attributes that its text, address and tag don't show. */
function hiddenAttributes(element: Element) {
  return element.getAttributeNames().flatMap((name) => {
    if (["href", "src", "alt"].includes(name)) return [];
    const value = element.getAttribute(name) ?? "";
    // WordPress's own names for a block, such as wp-block-heading.
    const kept =
      name === "class" ? value.replaceAll(/\bwp-[\w-]+/g, "").trim() : value;
    return name === "class" && !kept ? [] : [`${name}=${kept}`];
  });
}

/**
 * Builds React elements from the HTML, so none of its own markup, styles or
 * scripts reach the page. Null when that would leave out something it does.
 * Links and images that aren't in `known` get a numbered note with their
 * address, since their text can say anything.
 */
function readHtml(html: string, base: string, known?: string[]) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const addresses: string[] = [];
  const targets: string[] = [];
  const notes: string[] = [];
  const shown: string[] = [];
  const hidden: string[] = [];
  let complete = true;

  function note(label: string, address: string) {
    const target = `${label} ${address}`;
    addresses.push(address);
    targets.push(target);
    if (!known || known.includes(target)) return null;
    if (!notes.includes(address)) notes.push(address);
    return <sup>{notes.indexOf(address) + 1}</sup>;
  }

  function show(node: Node, key: number): ReactNode {
    if (node instanceof Text) {
      const blank = !node.data.trim();
      if (!blank) shown.push(node.data);
      const parent = node.parentNode?.nodeName.toLowerCase() ?? "";
      if (blank) return TABLE_PARTS.has(parent) ? null : " ";
      return node.data;
    }
    if (node instanceof Comment) {
      if (!BLOCK_MARK.test(node.data)) complete = false;
      const settings = node.data.replace(SHOWN_SETTINGS, "").trim();
      if (settings.includes("{")) hidden.push(settings);
      return null;
    }
    if (!(node instanceof Element)) return null;
    const tag = node.localName;
    if (
      !TAGS.has(tag) ||
      node.getAttributeNames().some((name) => name.startsWith("on"))
    ) {
      complete = false;
      return null;
    }
    shown.push(`<${tag}>`);
    const attributes = hiddenAttributes(node);
    if (attributes.length)
      hidden.push([tag, node.getAttribute("href"), ...attributes].join(" "));
    if (tag === "img") {
      // Loading it would let a page or a reply call any address from here.
      const src = node.getAttribute("src") ?? "";
      const alt = node.getAttribute("alt") || src;
      const label = `Image: ${alt}`;
      shown.push(label);
      return (
        <span key={key} className="agent-approval-image" title={src}>
          <ImageIcon aria-hidden /> <span className="sr-only">Image: </span>
          {alt}
          {note(label, src)}
        </span>
      );
    }
    if (VOID_TAGS.has(tag)) return createElement(tag, { key });
    const children = [...node.childNodes].map(show);
    const address = node.getAttribute("href");
    if (tag !== "a" || address === null)
      return createElement(tag, { key }, ...children);
    const href = safeHttpUrl(
      URL.canParse(address, base) ? new URL(address, base).href : null,
    );
    if (!href) complete = false;
    return (
      <Fragment key={key}>
        <a href={href ?? undefined} target="_blank" rel="noreferrer">
          {children}
        </a>
        {note(node.textContent ?? "", address)}
      </Fragment>
    );
  }

  const content = [...template.content.childNodes].map(show);
  return complete
    ? {
        content,
        addresses,
        targets,
        notes,
        shown: shown.join("\n"),
        hidden: hidden.join("\n"),
      }
    : null;
}

/**
 * How the two values read on a page. Null when the member has to see the code
 * to know what they are approving.
 */
export function renderHtmlChange(
  before: string | undefined,
  after: string | undefined,
  base: string,
) {
  const old = readHtml(before ?? "", base);
  const next = old && readHtml(after ?? "", base, old.targets);
  if (!old || !next || old.shown === next.shown) return null;
  // Such as a link that loses its nofollow. Something new has nothing to lose.
  if (before && after && old.hidden !== next.hidden) return null;
  // A link or image that now points elsewhere can look the same.
  if (after && !old.addresses.every((it) => next.addresses.includes(it)))
    return null;
  return { before: old.content, after: next.content, notes: next.notes };
}
