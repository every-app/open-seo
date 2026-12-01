import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Seg } from "@/client/components/optic";
import { setDistanceUnit } from "@/serverFunctions/distance-unit";
import { DistanceUnit } from "@/shared/distance-unit";
import { distanceUnitQueryOptions } from "./distanceUnitQueries";
import { Row } from "./optic/layout";

const UNIT_OPTIONS = [
  { value: DistanceUnit.Mi, label: "Miles" },
  { value: DistanceUnit.Km, label: "Kilometers" },
];

export function DistanceUnitSetting() {
  const queryClient = useQueryClient();
  const query = useQuery(distanceUnitQueryOptions());
  const save = useMutation({
    mutationFn: (unit: DistanceUnit) => setDistanceUnit({ data: { unit } }),
    onSuccess: (_, unit) => {
      queryClient.setQueryData(distanceUnitQueryOptions().queryKey, unit);
      toast.success(
        `Distances now show in ${unit === DistanceUnit.Mi ? "miles" : "kilometers"}`,
      );
    },
    onError: () => toast.error("We couldn't save your distance unit."),
  });

  return (
    <Row label="Distances">
      {query.data ? (
        <Seg
          label="Distance unit"
          options={UNIT_OPTIONS.map((option) => ({
            ...option,
            disabled: save.isPending,
          }))}
          value={save.isPending ? save.variables : query.data}
          onChange={(unit) => {
            if (unit !== query.data) save.mutate(unit);
          }}
        />
      ) : (
        // Keeps the row's height while the saved unit loads.
        <span className="o-ghost" style={{ width: 160, height: 32 }} />
      )}
    </Row>
  );
}
