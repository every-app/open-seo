CREATE TABLE `cluster_keywords` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`cluster_id` text NOT NULL,
	`keyword` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cluster_id`) REFERENCES `topic_clusters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cluster_keywords_cluster_keyword_idx` ON `cluster_keywords` (`cluster_id`,`keyword`);--> statement-breakpoint
CREATE TABLE `competitive_observations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`domain` text NOT NULL,
	`keyword` text NOT NULL,
	`position` integer,
	`url` text,
	`search_volume` integer,
	`difficulty` integer,
	`traffic` real,
	`observed_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `competitive_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `competitive_observations_run_domain_keyword_idx` ON `competitive_observations` (`run_id`,`domain`,`keyword`);--> statement-breakpoint
CREATE INDEX `competitive_observations_project_run_idx` ON `competitive_observations` (`project_id`,`run_id`);--> statement-breakpoint
CREATE TABLE `competitive_rivals` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`domain` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `competitive_rivals_project_domain_idx` ON `competitive_rivals` (`project_id`,`domain`);--> statement-breakpoint
CREATE TABLE `competitive_run_domains` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`domain` text NOT NULL,
	`is_own` integer NOT NULL,
	`kind` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `competitive_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `competitive_run_domains_run_domain_idx` ON `competitive_run_domains` (`run_id`,`domain`);--> statement-breakpoint
CREATE TABLE `competitive_run_keywords` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`cluster_id` text NOT NULL,
	`cluster_name` text NOT NULL,
	`target_url` text,
	`keyword` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `competitive_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `competitive_run_keywords_run_cluster_keyword_idx` ON `competitive_run_keywords` (`run_id`,`cluster_id`,`keyword`);--> statement-breakpoint
CREATE TABLE `competitive_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`location_code` integer NOT NULL,
	`language_code` text NOT NULL,
	`row_depth` integer NOT NULL,
	`status` text NOT NULL,
	`estimated_credits` integer NOT NULL,
	`source` text NOT NULL,
	`started_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `competitive_runs_project_started_idx` ON `competitive_runs` (`project_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `topic_clusters` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`target_url` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `topic_clusters_project_idx` ON `topic_clusters` (`project_id`);