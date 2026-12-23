import { env } from "cloudflare:workers";
import { z } from "zod";
import { resolveUserContextFromHeaders } from "@/middleware/ensure-user/resolve";
import { getAccessibleProject } from "@/server/features/projects/services/projects";
import { aiBrandLabel } from "@/shared/ai-visibility";
import type { AiExportInput } from "@/types/schemas/ai-visibility";
import { loadAiFullAnswers } from "./aiVisibilityResults";
import { AiVisibilityError } from "./aiVisibilityErrors";

function csvCell(value: string | number | boolean | null | undefined) {
  let text = value == null ? "" : String(value);
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

const CSV_COLUMNS = [
  "run_id",
  "observation_id",
  "prompt",
  "engine",
  "status",
  "collected_at",
  "brand_mentions",
  "citation_urls",
  "answer",
  "exclude_from_metrics",
];

type FullAnswers = Awaited<ReturnType<typeof loadAiFullAnswers>>;

async function* csvExport({ answers }: FullAnswers) {
  yield CSV_COLUMNS.map(csvCell).join(",");
  for await (const some of answers)
    yield some
      .map((a) =>
        [
          a.observation.runId,
          a.observation.id,
          a.observation.prompt,
          a.observation.engine,
          a.observation.status,
          a.observation.collectedAt,
          a.observation.brands
            .filter((b) => b.mentioned)
            .map((b) => aiBrandLabel(b))
            .join("; "),
          a.sources.map((s) => s.url).join("; "),
          a.answerText,
          a.observation.excludeFromMetrics,
        ]
          .map(csvCell)
          .join(","),
      )
      .map((row) => `\r\n${row}`)
      .join("");
}

async function* jsonExport(
  projectId: string,
  { result, answers }: FullAnswers,
) {
  const head = JSON.stringify({
    exportedAt: new Date().toISOString(),
    projectId,
    run: result.run,
    coverage: result.coverage,
  });
  yield `${head.slice(0, -1)},"answers":[`;
  let separator = "\n";
  for await (const some of answers) {
    yield separator + some.map((a) => JSON.stringify(a)).join(",\n");
    separator = ",\n";
  }
  yield "\n]}\n";
}

/** Uploads a large file in parts, so it never sits in memory whole. */
async function putChunks(
  key: string,
  chunks: AsyncIterable<string>,
  options: R2PutOptions & R2MultipartOptions,
) {
  let rest = new Blob([]);
  let upload: R2MultipartUpload | undefined;
  const parts: R2UploadedPart[] = [];
  const send = async (part: Blob) => {
    upload ??= await env.R2.createMultipartUpload(key, options);
    parts.push(await upload.uploadPart(parts.length + 1, part));
  };
  // The Docker edition's R2 has no multipart uploads, nor a 128 MB limit.
  // Elsewhere parts must be 5 MiB or more, and all but the last the same size.
  const partBytes =
    "createMultipartUpload" in env.R2 ? 8 * 1024 * 1024 : Infinity;
  try {
    for await (const text of chunks) {
      rest = new Blob([rest, text]);
      while (rest.size > partBytes) {
        await send(rest.slice(0, partBytes));
        rest = rest.slice(partBytes);
      }
    }
    if (!parts.length) {
      await env.R2.put(key, await rest.text(), options);
      return;
    }
    await send(rest);
    await upload?.complete(parts);
  } catch (error) {
    await upload?.abort().catch(() => {});
    throw error;
  }
}

/** `baseUrl` is the app's public origin; the link must work outside the app. */
export async function exportAiData(input: AiExportInput, baseUrl: string) {
  if (input.includeHistory)
    throw new AiVisibilityError(
      "EXPORT_SCOPE",
      "Choose one run to export. Prompt history can be inspected separately.",
    );
  const full = await loadAiFullAnswers(input);
  if (!full.result.runId)
    throw new AiVisibilityError(
      "NO_RESULTS",
      "There is no baseline or scheduled run to export. Select a manual run explicitly if that is the evidence you want.",
    );
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  await putChunks(
    `ai-visibility/${input.projectId}/exports/${id}`,
    input.format === "json"
      ? jsonExport(input.projectId, full)
      : csvExport(full),
    {
      httpMetadata: {
        contentType: input.format === "json" ? "application/json" : "text/csv",
      },
      customMetadata: { expiresAt, format: input.format },
    },
  );
  const url = new URL("/api/ai-visibility/download", baseUrl);
  url.searchParams.set("projectId", input.projectId);
  url.searchParams.set("exportId", id);
  return {
    url: url.toString(),
    expiresAt,
    format: input.format,
  };
}

export async function handleAiVisibilityDownload(
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "GET")
    return new Response("Method not allowed", { status: 405 });
  const projectId = z
    .string()
    .uuid()
    .safeParse(url.searchParams.get("projectId"));
  if (!projectId.success) return new Response("Not found", { status: 404 });
  let auth;
  try {
    auth = await resolveUserContextFromHeaders(request.headers);
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
  const project = await getAccessibleProject(auth, projectId.data);
  if (!project) return new Response("Not found", { status: 404 });
  const id = z.string().uuid().safeParse(url.searchParams.get("exportId"));
  if (!id.success) return new Response("Not found", { status: 404 });
  const object = await env.R2.get(
    `ai-visibility/${projectId.data}/exports/${id.data}`,
  );
  if (!object) return new Response("Not found", { status: 404 });
  if (
    !object.customMetadata?.expiresAt ||
    object.customMetadata.expiresAt < new Date().toISOString()
  )
    return new Response("Export expired", { status: 410 });
  const format = object.customMetadata.format === "csv" ? "csv" : "json";
  return new Response(object.body, {
    headers: {
      "Content-Type":
        format === "csv" ? "text/csv; charset=utf-8" : "application/json",
      "Content-Disposition": `attachment; filename="ai-visibility.${format}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
