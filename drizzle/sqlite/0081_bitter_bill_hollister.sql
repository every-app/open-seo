ALTER TABLE `local_rank_checks` ADD `trigger` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `local_rank_trackers` ADD `schedule_interval` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `local_rank_trackers` ADD `next_check_at` text;--> statement-breakpoint
ALTER TABLE `local_rank_trackers` ADD `last_skip_reason` text;--> statement-breakpoint
CREATE INDEX `local_rank_trackers_due_idx` ON `local_rank_trackers` (`schedule_interval`,`next_check_at`);