CREATE INDEX CONCURRENTLY "audits_status_started_idx" ON "audits" USING btree ("status","started_at");--> statement-breakpoint
CREATE INDEX CONCURRENTLY "audits_completed_idx" ON "audits" USING btree ("completed_at");--> statement-breakpoint
CREATE INDEX CONCURRENTLY "gsc_connections_connector_idx" ON "gsc_connections" USING btree ("connected_by_user_id","gsc_account_id");