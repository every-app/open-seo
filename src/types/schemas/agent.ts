import { z } from "zod";

export const AGENT_TURN_TIMEOUT_MS = 240000;

export enum TurnStatus {
  Running = "running",
  Complete = "complete",
  Stopped = "stopped",
  Interrupted = "interrupted",
  Failed = "failed",
  Approval = "approval",
}

export const chatScope = z.object({
  projectId: z.string().min(1),
  threadId: z.uuid(),
});

export const sendSchema = chatScope.extend({
  parentId: z.uuid().nullable(),
  id: z.uuid(),
  message: z.union([
    z.object({ text: z.string().trim().min(1).max(12000) }),
    z.object({ approve: z.boolean() }),
  ]),
});
export type SendInput = z.infer<typeof sendSchema>;

export const activitySchema = z.object({
  title: z.string(),
  url: z.string().optional(),
  failed: z.boolean().optional(),
  startedAt: z.number().optional(),
});
export type Activity = z.infer<typeof activitySchema>;

export const previewSchema = z.object({
  title: z.string(),
  note: z.string().optional(),
  project: z.string(),
  fields: z.array(z.object({ label: z.string(), values: z.array(z.string()) })),
});
export type ActionPreview = z.infer<typeof previewSchema>;

export const turnSchema = z.object({
  id: z.string(),
  question: z.string(),
  answer: z.string(),
  status: z.enum(TurnStatus),
  activity: z.array(activitySchema),
  approval: previewSchema.nullable(),
  error: z.string().nullable(),
});

export type Turn = z.infer<typeof turnSchema>;
