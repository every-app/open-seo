CREATE TABLE "insight_dashboard_widgets" (
	"id" text PRIMARY KEY NOT NULL,
	"dashboard_id" text NOT NULL,
	"project_id" text NOT NULL,
	"metric_id" text NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_dashboards" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "insight_dashboard_widgets" ADD CONSTRAINT "insight_dashboard_widgets_dashboard_id_insight_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."insight_dashboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_dashboard_widgets" ADD CONSTRAINT "insight_dashboard_widgets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_dashboards" ADD CONSTRAINT "insight_dashboards_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "insight_dashboard_widgets_order_idx" ON "insight_dashboard_widgets" USING btree ("dashboard_id","sort_order");--> statement-breakpoint
CREATE INDEX "insight_dashboard_widgets_project_idx" ON "insight_dashboard_widgets" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "insight_dashboards_project_idx" ON "insight_dashboards" USING btree ("project_id","updated_at");