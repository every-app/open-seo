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
CREATE INDEX `insight_dashboards_project_idx` ON `insight_dashboards` (`project_id`,`updated_at`);