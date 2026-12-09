CREATE TABLE "cannibalization_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"query" text NOT NULL,
	"classification" text NOT NULL,
	"primary_url" text,
	"notes" text NOT NULL,
	"reviewed_by_user_id" text NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cannibalization_cases" ADD CONSTRAINT "cannibalization_cases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cannibalization_cases_project_query_idx" ON "cannibalization_cases" USING btree ("project_id","query");