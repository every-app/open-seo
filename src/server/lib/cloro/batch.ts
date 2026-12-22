import { z } from "zod";
import { cloroPost, type CloroMonitor } from "./client";
import { AppError } from "@/server/lib/errors";

const BACKGROUND_ASYNC_PRIORITY = 2;
const result = z.discriminatedUnion("success", [
  z.object({
    success: z.literal(true),
    index: z.number().int().nonnegative(),
    task: z.object({ id: z.string().min(1) }),
    credits: z
      .object({ creditsToCharge: z.number().nonnegative() })
      .optional()
      .catch(undefined),
  }),
  z.object({
    success: z.literal(false),
    index: z.number().int().nonnegative(),
    error: z
      .object({
        code: z.string().optional(),
        details: z
          .object({ taskId: z.string().min(1) })
          .optional()
          .catch(undefined),
      })
      .optional(),
  }),
]);

export type BatchResult = z.infer<typeof result>;
const batch = z.object({ success: z.literal(true), results: z.array(result) });

export async function submitCloroBatch(
  monitor: CloroMonitor,
  payloads: object[],
  delivery?: { idempotencyKey: string; deliverWithinMinutes: number },
) {
  const response = await cloroPost(
    "/v1/async/task/batch",
    payloads.map((payload) => ({
      taskType: monitor.toUpperCase(),
      priority: BACKGROUND_ASYNC_PRIORITY,
      payload,
      ...delivery,
    })),
  );
  const parsed = batch.safeParse(response.json);
  if (!parsed.success)
    throw new AppError(
      "INTERNAL_ERROR",
      "Cloro returned an invalid batch task response",
      { kind: "invalid_response" },
    );
  return parsed.data.results;
}
