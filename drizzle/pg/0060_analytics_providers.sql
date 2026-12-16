CREATE TABLE "analytics_key_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"provider" text NOT NULL,
	"host" text NOT NULL,
	"encrypted_api_key" text,
	"api_key_hint" text,
	"site_id" text NOT NULL,
	"site_name" text NOT NULL,
	"time_zone" text NOT NULL,
	"connected_by_user_id" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "analytics_provider" text;--> statement-breakpoint
ALTER TABLE "analytics_key_connections" ADD CONSTRAINT "analytics_key_connections_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytics_key_connections" ADD CONSTRAINT "analytics_key_connections_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_key_connections_project_provider_idx" ON "analytics_key_connections" USING btree ("project_id","provider");--> statement-breakpoint
CREATE INDEX "analytics_key_connections_organization_idx" ON "analytics_key_connections" USING btree ("organization_id");