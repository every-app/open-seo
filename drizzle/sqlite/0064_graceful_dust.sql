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
CREATE INDEX `catalog_items_project_category_idx` ON `catalog_items` (`project_id`,`category`);