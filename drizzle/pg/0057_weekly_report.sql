CREATE TABLE "weekly_report_sends" (
	"user_id" text NOT NULL,
	"week_start" text NOT NULL,
	"project_id" text,
	"status" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "weekly_report_sends_user_id_week_start_pk" PRIMARY KEY("user_id","week_start")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_project_id" text;--> statement-breakpoint
ALTER TABLE "weekly_report_sends" ADD CONSTRAINT "weekly_report_sends_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_updatedAt_userId_idx" ON "session" USING btree ("updated_at","user_id");