# Migrations

A migration changes many existing customers at once: a **filter** picks the customers and **operations** say what happens to each. It changes nobody until it runs, and nothing undoes a run.

## The loop

1. **Check the filter** with `previewMigration` and `filter`: a count and a small sample. Counting stops at 10,000: `count_capped: true` means at least that many. A 400 names the clause it refuses (`filter.customer.plan.plan_idd: unknown key`): fix that clause and retry. A `migration_filter_too_broad` answer means the filter is too wide to preview: narrow it by plan or customer. If the count surprises you, tighten the filter.
2. **Draft** with `createMigration`: `id`, the same `filter`, `operations`, and `no_billing_changes` when every item it touches is free. Always set the plan's `plan_id` in the filter.
3. **Try it** with `dryRunMigration` on a few customers (`limit: 5`, or `only` with ids). Read the outcome with `listMigrationRuns` (status and counts) and `listMigrationItemEvents` (what would change per customer).
4. **Hand it over.** Running it for everyone is a person's call: share the migration's `url` so they review it and press Run in the dashboard. `runMigrationForAll` never runs it; it answers `run_all_requires_human` with that url.
5. **Named customers only**, when the user asks to change specific customers now: `runMigrationForCustomers` with their ids. Dry-run them first.

## Filter

`{ "customer": CustomerFilter }`

- **Customer:** `customer_id`, `has_paid`, `plan` (a plan filter, or `{ "$some" | "$none": ... }`), `item` (shorthand for `plan.item`), `$and`, `$or`.
- **Plan:** `plan_id`, `version` (number or `$gt`, `$in`, ...), `addon`, `custom`, `paid`, `recurring`, `price`, `item`, `$or`.
- **Plan item** (the customer's own grant): `feature_id`, `feature_type`, `included` (the grant's amount), `unlimited`, `differs_from_plan` (the grant differs from the same feature's grant on the customer's plan version), `pooled`, `price`, `rollover`.

`plan.custom: true` matches any customized plan, which is usually far wider than intended; to find customers whose allotment differs from their plan, use `item.differs_from_plan`.

## Operations

`{ "customer": [operation, ...] }`

- `update_plan`: on the plan instance its `plan_filter` picks, move to a `version` and/or `customize` it (`price`, `add_items`, `remove_items`, `upsert_licenses`). `plan_filter` names the plan (`plan_id`, `version`); grant fields such as `differs_from_plan` go in the migration's filter. An unknown `plan_filter` key is refused with a 400 naming it, like a filter clause.
- `add_plan`: attach `plan_id`.

To set an allotment, remove the item with `remove_items` and add it back with `add_items` at the new amount; never use `update_items`. Every matched customer gets the same value.

Change a draft with `updateMigration`. While a live run over every customer the migration matches is queued or running, the edit is refused with `migration_run_blocks_edit`: wait for the run to finish, or ask a person to cancel it.

## Example: reset custom credit allotments to 10,000 a month

```json
{
  "id": "pro-custom-credits-to-10000",
  "filter": { "customer": { "plan": { "plan_id": "pro", "item": { "feature_id": "credits", "differs_from_plan": true } } } },
  "operations": { "customer": [ { "type": "update_plan", "plan_filter": { "plan_id": "pro" }, "customize": {
    "remove_items": [ { "feature_id": "credits" } ],
    "add_items": [ { "feature_id": "credits", "included": 10000, "reset": { "interval": "month" } } ] } } ] },
  "no_billing_changes": true
}
```
