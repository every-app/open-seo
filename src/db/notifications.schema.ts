import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import type { NotificationKind, DeclineState } from "@/shared/notifications";
import type { AuditIssueType } from "@/shared/audit-issues";
import { projects } from "./app.schema";
import { audits } from "./audit.schema";
import { user } from "./better-auth-schema";
import { gscConnections } from "./gsc.schema";

// One event per source. Removing either audit or the Google property also
// removes the comparison and all personal receipts.
export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind").$type<NotificationKind>().notNull(),
    createdAt: text("created_at").notNull(),
    auditId: text("audit_id").references(() => audits.id, {
      onDelete: "cascade",
    }),
    previousAuditId: text("previous_audit_id").references(() => audits.id, {
      onDelete: "cascade",
    }),
    issueType: text("issue_type").$type<AuditIssueType>(),
    affectedPages: integer("affected_pages"),
    connectionId: text("connection_id").references(() => gscConnections.id, {
      onDelete: "cascade",
    }),
    endDate: text("end_date"),
    clicks: integer("clicks"),
    previousClicks: integer("previous_clicks"),
  },
  (t) => [
    index("notifications_project_idx").on(t.projectId, t.createdAt, t.id),
    index("notifications_created_idx").on(t.createdAt, t.id),
    uniqueIndex("notifications_audit_idx").on(t.auditId),
    index("notifications_previous_audit_idx").on(t.previousAuditId),
    uniqueIndex("notifications_search_idx").on(t.connectionId, t.endDate),
  ],
);

export const notificationReads = sqliteTable(
  "notification_reads",
  {
    notificationId: text("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    readAt: text("read_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.notificationId, t.userId] }),
    index("notification_reads_user_idx").on(t.userId),
  ],
);

export const searchNotificationState = sqliteTable(
  "search_notification_state",
  {
    connectionId: text("connection_id")
      .primaryKey()
      .references(() => gscConnections.id, { onDelete: "cascade" }),
    endDate: text("end_date").notNull(),
    decline: text("decline").$type<DeclineState>().notNull(),
    lastWin: text("last_win"),
  },
);
