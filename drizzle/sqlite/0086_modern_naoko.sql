ALTER TABLE `user_signup_campaigns` ADD `landing_page` text;--> statement-breakpoint
ALTER TABLE `user_signup_campaigns` ADD `last_page` text;--> statement-breakpoint
ALTER TABLE `user_signup_campaigns` ADD `referrer_domain` text;--> statement-breakpoint
ALTER TABLE `user_signup_campaigns` ADD `organization_id` text REFERENCES organization(id) ON DELETE set null;