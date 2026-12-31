CREATE TABLE "project_brand_rules" (
	"project_id" text NOT NULL,
	"position" integer NOT NULL,
	"pattern" text NOT NULL,
	CONSTRAINT "project_brand_rules_project_id_position_pk" PRIMARY KEY("project_id","position")
);
--> statement-breakpoint
ALTER TABLE "ai_runs" ADD COLUMN "brand_patterns" jsonb;--> statement-breakpoint
ALTER TABLE "project_brand_rules" ADD CONSTRAINT "project_brand_rules_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;