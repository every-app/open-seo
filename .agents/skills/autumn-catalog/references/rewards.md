# Rewards

Rewards are coupons or feature grants; referral programs hand them out. In a catalog update they are stated collections like plans: `rewards` and `referralPrograms` in `autumn.config.ts`, `rewards` and `referral_programs` in the API payload. Omit a collection to leave it untouched; an empty one under a complete payload deletes every reward. List existing rewards first and confirm plan and feature ids before creating one.

Rules:

- Each reward is exactly one of `coupon` or `feature_grant`.
- Coupons are `percentage_discount` (at most 100) or `fixed_discount` (major currency units). `plan_ids: null` means every plan; otherwise name current plan ids.
- Duration: `months` needs a positive `length`; `one_off` and `forever` need `length: null`.
- A feature grant needs at least one grant and one promo code. A boolean feature is granted with `included: null`; metered and credit features need a positive amount.
- Reward ids, promo codes, plan ids and feature ids within one reward are unique.

Promo codes on an existing reward:

- To add or remove a promo code, call `updateReward` with `add_promo_codes` or `remove_promo_codes`. The reward keeps every other code, so never list them.
- List rewards first to get the reward id and whether it is a coupon or a feature grant, then send the change under that type: `coupon` or `feature_grant`.
- A code's limit is `global_max_redemption` on a coupon and `max_uses` on a feature grant; leave it out (coupon) or send `null` (feature grant) for unlimited.
- Do not use a catalog update or resend `promo_codes` for this: both replace the whole list and drop any code left out. Send `promo_codes` only when asked to replace every code.
