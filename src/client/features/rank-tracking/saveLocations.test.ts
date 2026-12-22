import { expect, it, vi } from "vitest";
import { toast } from "sonner";
import { saveLocations } from "./saveLocations";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

it("keeps successful trackers on either side of a failed location and names the failure", async () => {
  const locations = ["Conway", "Charleston", "Greenville"].map((city) => ({
    locationName: `${city},South Carolina,United States`,
  }));
  const saved = await saveLocations(
    locations,
    async (location) => {
      if (location === locations[1]) throw new Error("Already tracked");
      return location;
    },
    "Some locations couldn't be added",
  );

  expect(saved).toEqual([locations[0], locations[2]]);
  expect(toast.error).toHaveBeenCalledWith(
    "Some locations couldn't be added",
    expect.objectContaining({
      description: "Charleston, South Carolina — Already tracked",
    }),
  );
});
