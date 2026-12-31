CREATE TABLE `project_brand_rules` (
	`project_id` text NOT NULL,
	`position` integer NOT NULL,
	`pattern` text NOT NULL,
	PRIMARY KEY(`project_id`, `position`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `ai_runs` ADD `brand_patterns` text;