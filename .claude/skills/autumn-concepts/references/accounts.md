### Accounts

- An account groups Autumn customers that are the same business — e.g. a company with separate US and EU customers, or a team that signed up twice. It answers "which customers belong together?"
- Accounts are display-only. Each customer keeps its own plans, balances, invoices and Stripe customer; linking, unlinking, moving or deleting an account never changes billing or access.
- A customer belongs to at most one account. Customers with no account are the default.

</intro>

<tools>

- `getAccount`: pass `account_id`, or the `customer_id` of any linked customer. Returns `{ id, name, customers: [{ id, name, email }], created_at }`. Fails with `account_not_found` when the customer isn't in an account — that's a normal answer ("not grouped with anyone"), not an error to retry.
- `updateAccount`: same lookup, plus `name` (`null` clears it), `new_account_id`, `add_customer_ids`, `remove_customer_ids` (up to 100 each).
  - Linking through a `customer_id` that has no account creates one (its `id` is null unless `new_account_id` is given; Autumn never generates one) containing that customer and the added ones.
  - Removing the last customer deletes the account and returns `null`.
  - Unlinking only removes the customer from the account; the customer itself is unchanged.

</tools>

<gotchas>

- Linking a customer that's already in another account fails with `customer_in_other_account` (details name the customer and its current account). Tell the user which account it's in and ask before retrying with `move: true`, which moves it out of the old account (an old account left empty is deleted).
- To find which customers share an account with a customer, call `getAccount` with its `customer_id` — don't infer grouping from names or email domains.
- `account_already_exists` means `new_account_id` is taken; pick another ID.
- A request to "merge" or "combine" customers' billing is not an account change — accounts can't share plans or balances. Say so rather than linking them.

</gotchas>
