import { toast } from "sonner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { formatLocationLabel } from "@/shared/keyword-locations";

// Each save can start a check and refresh metrics. Keep them sequential and
// report partial failures without asking people to repeat successful saves.
export async function saveLocations<
  T extends { locationName?: string | null },
  R,
>(locations: T[], save: (location: T) => Promise<R>, failure: string) {
  const saved: R[] = [];
  const failed: string[] = [];
  for (const location of locations) {
    try {
      saved.push(await save(location));
    } catch (error) {
      if (locations.length === 1 || !location.locationName) throw error;
      const name = formatLocationLabel(location.locationName, 2);
      failed.push(`${name} — ${getStandardErrorMessage(error)}`);
    }
  }
  if (!saved.length) throw new Error(failed.join("\n"));
  if (failed.length)
    toast.error(failure, { description: failed.join("\n"), duration: 10000 });
  return saved;
}
