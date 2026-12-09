CREATE TABLE `cannibalization_cases` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`query` text NOT NULL,
	`classification` text NOT NULL,
	`primary_url` text,
	`notes` text NOT NULL,
	`reviewed_by_user_id` text NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cannibalization_cases_project_query_idx` ON `cannibalization_cases` (`project_id`,`query`);