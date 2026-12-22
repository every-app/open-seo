CREATE TABLE `website_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`turn_id` text NOT NULL,
	`provider` text NOT NULL,
	`site_id` text NOT NULL,
	`action` text NOT NULL,
	`input` text NOT NULL,
	`preview` text NOT NULL,
	`status` text NOT NULL,
	`message` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`turn_id`) REFERENCES `agent_turns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `website_changes_turn_idx` ON `website_changes` (`turn_id`);--> statement-breakpoint
CREATE TABLE `website_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`encrypted_grant` text,
	`site_id` text,
	`site_name` text,
	`site_url` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `website_connections_owner_provider_idx` ON `website_connections` (`project_id`,`user_id`,`provider`);