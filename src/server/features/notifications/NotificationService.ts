import { NotificationKind } from "@/shared/notifications";
import { NotificationRepository } from "./NotificationRepository";

function changePercent({
  clicks,
  previousClicks,
}: {
  clicks: number | null;
  previousClicks: number | null;
}) {
  if (clicks === null || !previousClicks)
    throw new Error("Incomplete search comparison");
  return Math.round((Math.abs(clicks - previousClicks) * 100) / previousClicks);
}

function present({
  event,
  projectName,
  readAt,
}: Awaited<ReturnType<typeof NotificationRepository.list>>["rows"][number]) {
  const { id, projectId, createdAt, kind, auditId, issueType, endDate } = event;
  const common = {
    id,
    projectId,
    projectName,
    createdAt,
    read: readAt !== null,
  };
  if (kind === NotificationKind.Audit) {
    if (!auditId || !event.affectedPages)
      throw new Error("Incomplete audit comparison");
    return {
      ...common,
      kind,
      auditId,
      issueType,
      affectedPages: event.affectedPages,
    } as const;
  }
  if (!endDate) throw new Error("Missing comparison date");
  return { ...common, kind, endDate, percent: changePercent(event) } as const;
}

async function list(...args: Parameters<typeof NotificationRepository.list>) {
  const { rows, next } = await NotificationRepository.list(...args);
  return { items: rows.map(present), next };
}

export const NotificationService = {
  list,
  hasUnread: NotificationRepository.hasUnread,
  markRead: NotificationRepository.markRead,
};
