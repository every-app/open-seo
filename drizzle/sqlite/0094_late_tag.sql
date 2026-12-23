ALTER TABLE `ai_observations` ADD `exclude_from_metrics` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_prompts` ADD `exclude_from_metrics` integer DEFAULT false NOT NULL;