ALTER TABLE `rank_check_runs` ADD `market_version` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `rank_check_runs` ADD `domain` text;--> statement-breakpoint
ALTER TABLE `rank_check_runs` ADD `location_code` integer;--> statement-breakpoint
ALTER TABLE `rank_check_runs` ADD `location_name` text;--> statement-breakpoint
ALTER TABLE `rank_check_runs` ADD `language_code` text;--> statement-breakpoint
ALTER TABLE `rank_tracking_configs` ADD `market_version` integer DEFAULT 0 NOT NULL;