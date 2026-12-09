CREATE TABLE "catalog_imports" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"file_name" text NOT NULL,
	"imported_by_user_id" text NOT NULL,
	"accepted_rows" integer NOT NULL,
	"rejected_rows" integer NOT NULL,
	"status" text DEFAULT 'importing' NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog_items" (
	"id" text PRIMARY KEY NOT NULL,
	"import_id" text NOT NULL,
	"project_id" text NOT NULL,
	"product_id" text NOT NULL,
	"group_id" text,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"price_cents" integer NOT NULL,
	"currency" text NOT NULL,
	"availability" text NOT NULL,
	"size" text,
	"color" text,
	"source_updated_at" text NOT NULL
);
--> statement-breakpoint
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
CREATE TABLE "cluster_keywords" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"cluster_id" text NOT NULL,
	"keyword" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competitive_observations" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"run_id" text NOT NULL,
	"domain" text NOT NULL,
	"keyword" text NOT NULL,
	"position" integer,
	"url" text,
	"search_volume" integer,
	"difficulty" integer,
	"traffic" real,
	"observed_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competitive_rivals" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"domain" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competitive_run_domains" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"run_id" text NOT NULL,
	"domain" text NOT NULL,
	"is_own" integer NOT NULL,
	"kind" text
);
--> statement-breakpoint
CREATE TABLE "competitive_run_keywords" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"run_id" text NOT NULL,
	"cluster_id" text NOT NULL,
	"cluster_name" text NOT NULL,
	"target_url" text,
	"keyword" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competitive_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"location_code" integer NOT NULL,
	"language_code" text NOT NULL,
	"row_depth" integer NOT NULL,
	"status" text NOT NULL,
	"estimated_credits" integer NOT NULL,
	"source" text NOT NULL,
	"started_at" text NOT NULL,
	"completed_at" text
);
--> statement-breakpoint
CREATE TABLE "topic_clusters" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"name" text NOT NULL,
	"target_url" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD CONSTRAINT "catalog_imports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_import_id_catalog_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."catalog_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_dashboard_widgets" ADD CONSTRAINT "insight_dashboard_widgets_dashboard_id_insight_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."insight_dashboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_dashboard_widgets" ADD CONSTRAINT "insight_dashboard_widgets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_dashboards" ADD CONSTRAINT "insight_dashboards_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cluster_keywords" ADD CONSTRAINT "cluster_keywords_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cluster_keywords" ADD CONSTRAINT "cluster_keywords_cluster_id_topic_clusters_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "public"."topic_clusters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_observations" ADD CONSTRAINT "competitive_observations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_observations" ADD CONSTRAINT "competitive_observations_run_id_competitive_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."competitive_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_rivals" ADD CONSTRAINT "competitive_rivals_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_run_domains" ADD CONSTRAINT "competitive_run_domains_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_run_domains" ADD CONSTRAINT "competitive_run_domains_run_id_competitive_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."competitive_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_run_keywords" ADD CONSTRAINT "competitive_run_keywords_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_run_keywords" ADD CONSTRAINT "competitive_run_keywords_run_id_competitive_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."competitive_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitive_runs" ADD CONSTRAINT "competitive_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_clusters" ADD CONSTRAINT "topic_clusters_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_imports_project_created_idx" ON "catalog_imports" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_items_import_product_idx" ON "catalog_items" USING btree ("import_id","product_id");--> statement-breakpoint
CREATE INDEX "catalog_items_project_category_idx" ON "catalog_items" USING btree ("project_id","category");--> statement-breakpoint
CREATE UNIQUE INDEX "insight_dashboard_widgets_order_idx" ON "insight_dashboard_widgets" USING btree ("dashboard_id","sort_order");--> statement-breakpoint
CREATE INDEX "insight_dashboard_widgets_project_idx" ON "insight_dashboard_widgets" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "insight_dashboards_project_idx" ON "insight_dashboards" USING btree ("project_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cluster_keywords_cluster_keyword_idx" ON "cluster_keywords" USING btree ("cluster_id","keyword");--> statement-breakpoint
CREATE UNIQUE INDEX "competitive_observations_run_domain_keyword_idx" ON "competitive_observations" USING btree ("run_id","domain","keyword");--> statement-breakpoint
CREATE INDEX "competitive_observations_project_run_idx" ON "competitive_observations" USING btree ("project_id","run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "competitive_rivals_project_domain_idx" ON "competitive_rivals" USING btree ("project_id","domain");--> statement-breakpoint
CREATE UNIQUE INDEX "competitive_run_domains_run_domain_idx" ON "competitive_run_domains" USING btree ("run_id","domain");--> statement-breakpoint
CREATE UNIQUE INDEX "competitive_run_keywords_run_cluster_keyword_idx" ON "competitive_run_keywords" USING btree ("run_id","cluster_id","keyword");--> statement-breakpoint
CREATE INDEX "competitive_runs_project_started_idx" ON "competitive_runs" USING btree ("project_id","started_at");--> statement-breakpoint
CREATE INDEX "topic_clusters_project_idx" ON "topic_clusters" USING btree ("project_id");