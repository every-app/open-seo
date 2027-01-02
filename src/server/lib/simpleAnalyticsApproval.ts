import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/server/lib/apiKeyEncryption";
import { AppError } from "@/server/lib/errors";
import { analyticsKeyOnGateway } from "@/server/features/analytics/gatewayAnalytics";

type Binding = { projectId: string; userId: string; siteDomain: string };
async function agent(
  action: "request" | "token",
  body: Record<string, string>,
) {
  if (await analyticsKeyOnGateway())
    throw new AppError(
      "VALIDATION_ERROR",
      "Simple Analytics is unavailable on the Every App gateway.",
    );
  const response = await fetch(
    "https://dashboard.simpleanalytics.com/api/agent/" + action,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok && response.status !== 400)
    throw new AppError(
      "VALIDATION_ERROR",
      "Simple Analytics could not complete authorization. Try again.",
    );
  const data: unknown = await response.json();
  return data;
}

export async function beginApproval(binding: Binding) {
  const result = z
    .object({
      device_code: z.string().min(1),
      user_code: z.string().min(1),
      expires_in: z.number().positive(),
      interval: z.number().positive(),
    })
    .parse(
      await agent("request", { name: "OpenSEO (" + binding.siteDomain + ")" }),
    );
  const ticket = await encryptSecret(
    JSON.stringify({
      ...binding,
      deviceCode: result.device_code,
      expires: Date.now() + result.expires_in * 1000,
    }),
  );
  return {
    ticket,
    code: result.user_code,
    interval: result.interval,
  };
}

export async function redeemApproval(binding: Binding, ticket: string) {
  const challenge = z
    .object({
      projectId: z.literal(binding.projectId),
      userId: z.literal(binding.userId),
      siteDomain: z.literal(binding.siteDomain),
      expires: z.number(),
      deviceCode: z.string(),
    })
    .safeParse(JSON.parse(await decryptSecret(ticket)));
  if (!challenge.success || challenge.data.expires <= Date.now())
    throw new AppError(
      "VALIDATION_ERROR",
      "Start a new Simple Analytics approval.",
    );
  const result = z
    .union([
      z.object({ access_token: z.string().min(1) }),
      z.object({ error: z.string() }),
    ])
    .parse(await agent("token", { device_code: challenge.data.deviceCode }));
  if ("access_token" in result) return result.access_token;
  if (result.error === "authorization_pending") return null;
  throw new AppError(
    "VALIDATION_ERROR",
    "Approval expired or was declined. Start again.",
  );
}
