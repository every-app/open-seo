CREATE TABLE `analytics_key_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`provider` text NOT NULL,
	`host` text NOT NULL,
	`encrypted_api_key` text,
	`api_key_hint` text,
	`site_id` text NOT NULL,
	`site_name` text NOT NULL,
	`time_zone` text NOT NULL,
	`connected_by_user_id` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `analytics_key_connections_project_provider_idx` ON `analytics_key_connections` (`project_id`,`provider`);--> statement-breakpoint
CREATE INDEX `analytics_key_connections_organization_idx` ON `analytics_key_connections` (`organization_id`);--> statement-breakpoint
ALTER TABLE `projects` ADD `analytics_provider` text;