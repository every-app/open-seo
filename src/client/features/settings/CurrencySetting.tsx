import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Seg } from "@/client/components/optic";
import { setCurrency } from "@/serverFunctions/currency";
import { Currency, CURRENCY_NAMES } from "@/shared/currency";
import { currencyQueryOptions } from "./currencyQueries";
import { Row } from "./optic/layout";

const CURRENCY_OPTIONS = [
  { value: Currency.Usd, label: "USD" },
  { value: Currency.Eur, label: "EUR" },
  { value: Currency.Gbp, label: "GBP" },
  { value: Currency.Aud, label: "AUD" },
];

export function CurrencySetting() {
  const queryClient = useQueryClient();
  const query = useQuery(currencyQueryOptions());
  const save = useMutation({
    mutationFn: (currency: Currency) => setCurrency({ data: { currency } }),
    onSuccess: async (_, currency) => {
      // Switching currency needs the matching exchange rate.
      await queryClient.invalidateQueries({
        queryKey: currencyQueryOptions().queryKey,
      });
      toast.success(`CPC now shows in ${CURRENCY_NAMES[currency]}`);
    },
    onError: () => toast.error("We couldn't save your currency."),
  });

  return (
    <Row label="Currency">
      {query.data ? (
        <Seg
          label="Currency"
          options={CURRENCY_OPTIONS.map((option) => ({
            ...option,
            disabled: save.isPending,
          }))}
          value={save.isPending ? save.variables : query.data.currency}
          onChange={(currency) => {
            if (currency !== query.data.currency) save.mutate(currency);
          }}
        />
      ) : (
        // Keeps the row's height while the saved currency loads.
        <span className="o-ghost" style={{ width: 160, height: 32 }} />
      )}
    </Row>
  );
}
