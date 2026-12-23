import { AppError } from "@/server/lib/errors";
import type { ErrorCode } from "@/shared/error-codes";

export interface ProviderCallCost {
  path: string[];
  costUsd: number;
}

export interface ProviderResponse<T> {
  data: T;
  billing: ProviderCallCost;
}

/** The provider completed a billable call, but its result cannot be used. */
export class ChargedProviderError extends AppError {
  constructor(
    code: ErrorCode,
    message: string,
    public readonly billing: ProviderCallCost,
    details?: Record<string, string>,
  ) {
    super(code, message, details);
    this.name = "ChargedProviderError";
  }
}
