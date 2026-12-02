ALTER TABLE "rank_check_runs" ADD COLUMN "market_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "rank_check_runs" ADD COLUMN "domain" text;--> statement-breakpoint
ALTER TABLE "rank_check_runs" ADD COLUMN "location_code" integer;--> statement-breakpoint
ALTER TABLE "rank_check_runs" ADD COLUMN "location_name" text;--> statement-breakpoint
ALTER TABLE "rank_check_runs" ADD COLUMN "language_code" text;--> statement-breakpoint
ALTER TABLE "rank_tracking_configs" ADD COLUMN "market_version" integer DEFAULT 0 NOT NULL;