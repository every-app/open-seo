import { DurableObject } from "cloudflare:workers";

// Erasure only. The exported Worker class name identifies the existing storage.
export class RetiredChatStorage extends DurableObject {
  async destroyForErasure(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      socket.close(1000, "Session closed");
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
