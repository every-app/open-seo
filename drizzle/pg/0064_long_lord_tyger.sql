ALTER TABLE "user_signup_campaigns" ADD COLUMN "landing_page" text;--> statement-breakpoint
ALTER TABLE "user_signup_campaigns" ADD COLUMN "last_page" text;--> statement-breakpoint
ALTER TABLE "user_signup_campaigns" ADD COLUMN "referrer_domain" text;--> statement-breakpoint
ALTER TABLE "user_signup_campaigns" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "user_signup_campaigns" ADD CONSTRAINT "user_signup_campaigns_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;