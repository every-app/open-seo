import type { CallToolResult } from "@modelcontextprotocol/server";

// This limits the combined human/model-readable text, not structured data,
// serialized response bytes, or model tokens.
export const MCP_TEXT_CHAR_BUDGET = 40_000;

type McpResponseMeta = {
  url?: string;
  projectId?: string;
  runId?: string;
  creditsCharged?: number;
  creditsRemaining?: number;
};

type McpImageBlock = {
  data: string;
  mimeType: string;
};

// Keep literal discriminants like status: "error" for the registry's schema check.
export function mcpResponse<const T extends Record<string, unknown>>(opts: {
  text: string;
  images?: McpImageBlock[];
  meta?: McpResponseMeta;
  structuredContent: T;
}): CallToolResult & {
  structuredContent: T & { meta?: Record<string, unknown> };
} {
  const truncationNotice =
    `\n\n[Text truncated at ${MCP_TEXT_CHAR_BUDGET.toLocaleString("en-US")} characters; this is partial text output. ` +
    "The structuredContent payload is unchanged. " +
    "Use pagination or a narrower request where supported; another call may charge credits.]";
  const text =
    opts.text.length > MCP_TEXT_CHAR_BUDGET
      ? opts.text.slice(0, MCP_TEXT_CHAR_BUDGET - truncationNotice.length) +
        truncationNotice
      : opts.text;
  const content: CallToolResult["content"] = [{ type: "text", text }];
  for (const image of opts.images ?? []) {
    content.push({
      type: "image",
      data: image.data,
      mimeType: image.mimeType,
    });
  }
  const meta = Object.fromEntries(
    Object.entries(opts.meta ?? {}).filter(([, value]) => value !== undefined),
  );
  if (Object.keys(meta).length === 0)
    return { content, structuredContent: opts.structuredContent };
  return {
    content,
    structuredContent: { ...opts.structuredContent, meta },
    _meta: meta,
  };
}

/**
 * A short preview of a long text field for a list response. mcpResponse puts
 * `text` AND `structuredContent` on the wire and clients count both, so a list
 * page carries every preview twice — full summaries or instructions at their
 * caps would be tens of KB on the one call every agent is told to make first.
 * The single-item read is where the whole field is returned.
 */
export const truncatePreview = (value: string, max = 300) =>
  value.length <= max ? value : `${value.slice(0, max).trimEnd()}…`;
