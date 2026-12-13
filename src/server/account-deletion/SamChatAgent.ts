import { DurableObject } from "cloudflare:workers";

// Keep the existing class name so account and project deletion can still
// erase transcripts created before Sam retired. No chat or history endpoint.
export class SamChatAgent extends DurableObject {
  async destroyForErasure(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      socket.close(1000, "Session closed");
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
