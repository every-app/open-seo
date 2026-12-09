// Replaces worker-mailer in the standalone build (vite.config.ts): its
// cloudflare:sockets import would load with the single server module, and
// celld has no TCP sockets. The Docker edition sends through its mail gateway.
export const WorkerMailer = {
  send(): Promise<void> {
    throw new Error("The standalone edition sends email through its gateway");
  },
};
