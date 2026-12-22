CREATE TABLE `notification_reads` (
	`notification_id` text NOT NULL,
	`user_id` text NOT NULL,
	`read_at` text NOT NULL,
	PRIMARY KEY(`notification_id`, `user_id`),
	FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_reads_user_idx` ON `notification_reads` (`user_id`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` text NOT NULL,
	`audit_id` text,
	`previous_audit_id` text,
	`issue_type` text,
	`affected_pages` integer,
	`connection_id` text,
	`end_date` text,
	`clicks` integer,
	`previous_clicks` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`audit_id`) REFERENCES `audits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`previous_audit_id`) REFERENCES `audits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `gsc_connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notifications_project_idx` ON `notifications` (`project_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `notifications_created_idx` ON `notifications` (`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_audit_idx` ON `notifications` (`audit_id`);--> statement-breakpoint
CREATE INDEX `notifications_previous_audit_idx` ON `notifications` (`previous_audit_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_search_idx` ON `notifications` (`connection_id`,`end_date`);--> statement-breakpoint
CREATE TABLE `search_notification_state` (
	`connection_id` text PRIMARY KEY NOT NULL,
	`end_date` text NOT NULL,
	`decline` text NOT NULL,
	`last_win` text,
	FOREIGN KEY (`connection_id`) REFERENCES `gsc_connections`(`id`) ON UPDATE no action ON DELETE cascade
);
