CREATE TABLE `catalog_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`file_name` text NOT NULL,
	`imported_by_user_id` text NOT NULL,
	`accepted_rows` integer NOT NULL,
	`rejected_rows` integer NOT NULL,
	`status` text DEFAULT 'importing' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `catalog_imports_project_created_idx` ON `catalog_imports` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `catalog_items` (
	`id` text PRIMARY KEY NOT NULL,
	`import_id` text NOT NULL,
	`project_id` text NOT NULL,
	`product_id` text NOT NULL,
	`group_id` text,
	`url` text NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`price_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`availability` text NOT NULL,
	`size` text,
	`color` text,
	`source_updated_at` text NOT NULL,
	FOREIGN KEY (`import_id`) REFERENCES `catalog_imports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `catalog_items_import_product_idx` ON `catalog_items` (`import_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `catalog_items_project_category_idx` ON `catalog_items` (`project_id`,`category`);--> statement-breakpoint
CREATE TABLE `insight_dashboard_widgets` (
	`id` text PRIMARY KEY NOT NULL,
	`dashboard_id` text NOT NULL,
	`project_id` text NOT NULL,
	`metric_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	FOREIGN KEY (`dashboard_id`) REFERENCES `insight_dashboards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `insight_dashboard_widgets_order_idx` ON `insight_dashboard_widgets` (`dashboard_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `insight_dashboard_widgets_project_idx` ON `insight_dashboard_widgets` (`project_id`);--> statement-breakpoint
CREATE TABLE `insight_dashboards` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `insight_dashboards_project_idx` ON `insight_dashboards` (`project_id`,`updated_at`);--> statement-breakpoint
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