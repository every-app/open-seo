CREATE TABLE `report_branding` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`logo` text,
	`accent` text NOT NULL,
	`white_label` integer NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `reports` ADD `guidance` text;--> statement-breakpoint
ALTER TABLE `report_templates` ADD `skill` text;