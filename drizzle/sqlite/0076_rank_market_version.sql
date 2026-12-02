ALTER TABLE `rank_check_runs` ADD `market_version` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `rank_tracking_configs` ADD `market_version` integer DEFAULT 0 NOT NULL;