CREATE TABLE "audit_schedules" (
	"project_id" text PRIMARY KEY NOT NULL,
	"schedule_interval" text DEFAULT 'manual' NOT NULL,
	"next_run_at" text,
	"start_url" text NOT NULL,
	"scope" text NOT NULL,
	"max_pages" integer DEFAULT 50 NOT NULL,
	"exclude_paths" text DEFAULT '[]' NOT NULL,
	"render_java_script" boolean DEFAULT false NOT NULL,
	"lighthouse_strategy" text DEFAULT 'none' NOT NULL,
	"last_scheduled_run_at" text,
	"last_skip_reason" text,
	"retry_after" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audits" ADD COLUMN "trigger" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "audits" ADD COLUMN "scheduled_for" text;--> statement-breakpoint
ALTER TABLE "audit_schedules" ADD CONSTRAINT "audit_schedules_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_schedules_due_idx" ON "audit_schedules" USING btree ("next_run_at","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "audits_scheduled_slot_idx" ON "audits" USING btree ("project_id","scheduled_for") WHERE "audits"."scheduled_for" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "audits_running_scheduled_idx" ON "audits" USING btree ("project_id") WHERE "audits"."trigger" = 'scheduled' and "audits"."status" = 'running';