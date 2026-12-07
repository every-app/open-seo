import { queryOptions } from "@tanstack/react-query";
import { getCurrency } from "@/serverFunctions/currency";

export const currencyQueryOptions = () =>
  queryOptions({
    queryKey: ["currency"],
    queryFn: () => getCurrency(),
  });
