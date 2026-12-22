CREATE TABLE "website_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"turn_id" text NOT NULL,
	"provider" text NOT NULL,
	"site_id" text NOT NULL,
	"action" text NOT NULL,
	"input" text NOT NULL,
	"preview" text NOT NULL,
	"status" text NOT NULL,
	"message" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "website_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"encrypted_grant" text,
	"site_id" text,
	"site_name" text,
	"site_url" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "website_changes" ADD CONSTRAINT "website_changes_turn_id_agent_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."agent_turns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_connections" ADD CONSTRAINT "website_connections_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_connections" ADD CONSTRAINT "website_connections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "website_changes_turn_idx" ON "website_changes" USING btree ("turn_id");--> statement-breakpoint
CREATE UNIQUE INDEX "website_connections_owner_provider_idx" ON "website_connections" USING btree ("project_id","user_id","provider");