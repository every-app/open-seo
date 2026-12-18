ALTER TABLE "agent_threads" ADD COLUMN "suggestion_position" integer;--> statement-breakpoint
ALTER TABLE "agent_threads" ADD COLUMN "suggestion_started_at" text;--> statement-breakpoint
ALTER TABLE "agent_threads" ADD COLUMN "suggested_question" text;