CREATE INDEX `audits_status_started_idx` ON `audits` (`status`,`started_at`);--> statement-breakpoint
CREATE INDEX `audits_completed_idx` ON `audits` (`completed_at`);--> statement-breakpoint
CREATE INDEX `gsc_connections_connector_idx` ON `gsc_connections` (`connected_by_user_id`,`gsc_account_id`);