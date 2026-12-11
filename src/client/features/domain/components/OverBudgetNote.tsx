import { WarningIcon } from "@phosphor-icons/react";

/**
 * Saved or linked filters that this scope can't send: the table shows
 * everything instead, and says why.
 */
export function OverBudgetNote({
  conditions,
  maxConditions,
}: {
  conditions: number;
  maxConditions: number;
}) {
  return (
    <p className="o-notice o-dom-budget-note" role="status">
      <WarningIcon aria-hidden />
      <span>
        Your saved filters need {conditions} conditions and this scope allows{" "}
        {maxConditions}, so they aren't applied. Open Filters to trim them.
      </span>
    </p>
  );
}
