CREATE TABLE `audit_schedules` (
	`project_id` text PRIMARY KEY NOT NULL,
	`schedule_interval` text DEFAULT 'manual' NOT NULL,
	`next_run_at` text,
	`start_url` text NOT NULL,
	`scope` text NOT NULL,
	`max_pages` integer DEFAULT 50 NOT NULL,
	`exclude_paths` text DEFAULT '[]' NOT NULL,
	`render_java_script` integer DEFAULT false NOT NULL,
	`lighthouse_strategy` text DEFAULT 'none' NOT NULL,
	`last_scheduled_run_at` text,
	`last_skip_reason` text,
	`retry_after` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `audit_schedules_due_idx` ON `audit_schedules` (`next_run_at`,`project_id`);--> statement-breakpoint
ALTER TABLE `audits` ADD `trigger` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `audits` ADD `scheduled_for` text;--> statement-breakpoint
CREATE UNIQUE INDEX `audits_scheduled_slot_idx` ON `audits` (`project_id`,`scheduled_for`) WHERE "audits"."scheduled_for" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `audits_running_scheduled_idx` ON `audits` (`project_id`) WHERE "audits"."trigger" = 'scheduled' and "audits"."status" = 'running';