CREATE TABLE "report_branding" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"logo" text,
	"accent" text NOT NULL,
	"white_label" boolean NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "guidance" text;--> statement-breakpoint
ALTER TABLE "report_templates" ADD COLUMN "skill" text;--> statement-breakpoint
ALTER TABLE "report_branding" ADD CONSTRAINT "report_branding_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;