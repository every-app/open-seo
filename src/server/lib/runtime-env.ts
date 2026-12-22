import {
  isEveryAppAuthMode,
  isHostedAuthMode,
  usesBetterAuth,
} from "@/lib/auth-mode";

let workersEnv: Record<string, unknown> | null | undefined;

export async function getOptionalEnvValue(
  name: string,
): Promise<string | undefined> {
  // Local development can supply values through process.env. An empty
  // string falls through to the Worker binding.
  const processValue =
    typeof process !== "undefined" ? process.env?.[name] : undefined;
  if (processValue) {
    return processValue;
  }
  const value = (await getWorkersEnv())?.[name];
  return typeof value === "string" && value !== "" ? value : undefined;
}

export async function getRequiredEnvValue(name: string): Promise<string> {
  const value = await getOptionalEnvValue(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export async function isHostedServerAuthMode(): Promise<boolean> {
  return isHostedAuthMode(await getOptionalEnvValue("AUTH_MODE"));
}

export async function isEveryAppServerAuthMode(): Promise<boolean> {
  return isEveryAppAuthMode(await getOptionalEnvValue("AUTH_MODE"));
}

export async function usesBetterAuthServer(): Promise<boolean> {
  return usesBetterAuth(await getOptionalEnvValue("AUTH_MODE"));
}

export async function getWorkersEnv(): Promise<Record<string, unknown> | null> {
  // Share the loaded value, never the promise: on Workers a promise can't
  // settle once the request that created it ends.
  if (workersEnv === undefined) workersEnv = await loadWorkersEnv();
  return workersEnv;
}

async function loadWorkersEnv(): Promise<Record<string, unknown> | null> {
  try {
    const workersModule = await import("cloudflare:workers");
    return isRecord(workersModule.env) ? workersModule.env : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
