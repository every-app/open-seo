import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { NotificationService } from "@/server/features/notifications/NotificationService";
import { requireAuthenticatedContext } from "@/serverFunctions/middleware";

const cursor = z.object({ id: z.uuid(), createdAt: z.iso.datetime() });

export const getNotificationStatus = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => ({
    userId: context.userId,
    organizationId: context.organizationId,
    unread: await NotificationService.hasUnread(context),
  }));

export const getNotifications = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(z.object({ before: cursor.optional() }))
  .handler(({ context, data }) =>
    NotificationService.list(context, data.before),
  );

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(
    z.union([z.object({ id: z.uuid() }), z.object({ through: cursor })]),
  )
  .handler(({ context, data }) => NotificationService.markRead(context, data));
