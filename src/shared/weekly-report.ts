/** Where one user's weekly report stands for one week. A row is claimed as
 *  Sending before any work, so a user is handled at most once a week. */
export enum WeeklyReportSendStatus {
  Sending = "sending",
  Sent = "sent",
  Skipped = "skipped",
  Failed = "failed",
}
