import { DurableObject } from "cloudflare:workers";
import { CLORO_SCHEDULED_CONCURRENCY } from "./queueLimits";

// Cloudflare Queue caps scheduled work separately, leaving the rest for live calls.
const CAPACITY = 95 - CLORO_SCHEDULED_CONCURRENCY;
const ACTIVE_LEASE_MS = 15 * 60_000;
// Cloro finishes the current attempt after disconnect. Allow its full five-minute retry window.
const DISCONNECT_LEASE_MS = 5 * 60_000;

/** One pool for production Cloro live searches. Only active leases occupy slots. */
export class CloroSlots extends DurableObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS slots (
        id TEXT NOT NULL,
        slot INTEGER NOT NULL,
        leaseUntil INTEGER NOT NULL,
        disconnected INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (id, slot)
      )
    `);
  }

  claim(id: string, count = 1): boolean {
    const { sql } = this.ctx.storage;
    const now = Date.now();
    sql.exec("DELETE FROM slots WHERE leaseUntil <= ?", now);
    // Synchronous storage keeps the capacity check and allocation together.
    const { used, owned } = sql
      .exec<{ used: number; owned: number }>(
        `SELECT count(*) AS used, count(*) FILTER (WHERE id = ?) AS owned FROM slots`,
        id,
      )
      .one();
    if (owned) {
      if (owned !== count) return false;
      return (
        sql.exec(
          "UPDATE slots SET leaseUntil = ? WHERE id = ? AND NOT disconnected",
          now + ACTIVE_LEASE_MS,
          id,
        ).rowsWritten === count
      );
    }
    if (used + count > CAPACITY) return false;
    for (let slot = 0; slot < count; slot++)
      sql.exec(
        "INSERT INTO slots (id, slot, leaseUntil) VALUES (?, ?, ?)",
        id,
        slot,
        now + ACTIVE_LEASE_MS,
      );
    return true;
  }

  finish(id: string, slot: number, disconnected: boolean) {
    const { sql } = this.ctx.storage;
    // Keep the existing slot for an interrupted call, even on duplicate cleanup.
    if (disconnected) {
      sql.exec(
        "UPDATE slots SET disconnected = 1, leaseUntil = ? WHERE id = ? AND slot = ? AND NOT disconnected",
        Date.now() + DISCONNECT_LEASE_MS,
        id,
        slot,
      );
    } else {
      sql.exec(
        "DELETE FROM slots WHERE id = ? AND slot = ? AND NOT disconnected",
        id,
        slot,
      );
    }
  }

  release(id: string, from = 0) {
    this.ctx.storage.sql.exec(
      "DELETE FROM slots WHERE id = ? AND slot >= ? AND NOT disconnected",
      id,
      from,
    );
  }
}
