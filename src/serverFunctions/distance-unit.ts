import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { DistanceUnitService } from "@/server/auth/distance-unit";
import { requireAuthenticatedRead } from "@/serverFunctions/middleware";
import { DistanceUnit, distanceUnitForCountry } from "@/shared/distance-unit";

export const getDistanceUnit = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedRead)
  .handler(({ context }) =>
    DistanceUnitService.get({
      userId: context.userId,
      fallback: distanceUnitForCountry(
        getRequest().headers.get("cf-ipcountry"),
      ),
    }),
  );

export const setDistanceUnit = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedRead)
  .validator(z.object({ unit: z.enum(DistanceUnit) }))
  .handler(({ data, context }) =>
    DistanceUnitService.set({ userId: context.userId, unit: data.unit }),
  );
