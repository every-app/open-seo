import { AsyncLocalStorage } from "node:async_hooks";

// Share one ceiling across provider reservations and model-backed research
// in an agent turn. Never block settlement of work that's already run.
export const toolCreditBudget = new AsyncLocalStorage<{ remaining: number }>();
