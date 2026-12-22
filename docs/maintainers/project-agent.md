# Project agent rollout

Hosted OpenSEO uses the numeric Flagship flag `agent-rollout-percent` in the hosted production app. The default variation controls the percentage of workspaces with access. Each workspace keeps its position as the percentage changes. Missing or unreadable values default to zero. Local no-auth, Every App and self-hosted deployments run independently of Flagship.

## Testing with developer accounts

Keep the public percentage as the default. Add numeric variations for **100** (always on) and **0** (always off). In Flagship, put the most specific rules first. The first matching rule wins.

| Who should see the agent        | Rule conditions                          |
| ------------------------------- | ---------------------------------------- |
| One developer in a sandbox      | Match both `userId` and `projectId`      |
| One developer in a workspace    | Match both `userId` and `organizationId` |
| One developer across workspaces | Match `userId`                           |
| Everyone in a test workspace    | Match `organizationId`                   |

Use exact internal IDs. The server supplies these three attributes from the authenticated project context. Targeting does not grant project membership. Switch a rule between **100** and **0** to test both states, then remove it to return to the normal rollout. Reload the app to refresh the sidebar.

**To stop access for everyone**, set the default to **0** and disable targeting rules. A zero default alone leaves matching developer rules active. Disabling rules alone still serves the default.

The server checks access on requests and before each new model step and tool dispatch. Users can still stop a running reply. Changes already dispatched and existing schedules can finish. Turning the flag down preserves history and ratings.

## Monitoring in PostHog

Run these queries separately in the production project's SQL editor. Events follow the existing analytics preferences. Keep prompts, answers, tool arguments, URLs and keywords out of event properties.

### Daily outcomes

A turn is one user request. The completion rate covers turns with a recorded outcome. Cost covers measured chat generation only. Tools and suggested questions are billed separately.

```sql
SELECT toDate(timestamp, 'America/Los_Angeles') AS day,
  uniqExact(properties.turn_id) AS turns, uniqExact(person_id) AS users,
  round(100 * uniqExactIf(properties.turn_id, properties.status = 'complete') / turns, 1) AS completion_pct,
  uniqExactIf(properties.turn_id, properties.status = 'interrupted') AS interrupted,
  uniqExactIf(properties.turn_id, properties.status = 'stopped') AS stopped,
  uniqExactIf(properties.turn_id, properties.status = 'failed') AS failed,
  countIf(toInt(properties.tool_failures) > 0) AS turns_with_tool_errors,
  round(quantileIf(0.9)(toFloat(properties.duration_ms) / 1000, properties.status = 'complete'), 1) AS completed_p90_seconds,
  round(sum(toFloat(properties.cost_usd)), 4) AS model_usd
FROM events WHERE event = 'agent:turn' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY day ORDER BY day DESC
```

### Starts without an outcome

A Worker can disappear before reporting. Reopening a chat can mark a stale reply interrupted and emit the missing outcome with `recovered = true`. Allow for ingestion delay and changes in analytics preferences.

```sql
SELECT count() AS started, countIf(finished = 0) AS no_outcome
FROM (
  SELECT properties.turn_id AS turn, countIf(event = 'agent:turn') AS finished
  FROM events
  WHERE event IN ('agent:turn_started', 'agent:turn') AND timestamp >= now() - INTERVAL 30 DAY
  GROUP BY turn
  HAVING countIf(event = 'agent:turn_started') > 0 AND min(timestamp) < now() - INTERVAL 10 MINUTE
)
```

### Repeat use

Count users with activity on at least two different Pacific calendar days.

```sql
SELECT count() AS users, countIf(days > 1) AS returning_users
FROM (SELECT person_id, uniqExact(toDate(timestamp, 'America/Los_Angeles')) AS days
FROM events WHERE event = 'agent:turn' AND timestamp >= now() - INTERVAL 30 DAY GROUP BY person_id)
```

### Skills

Each skill counts once per turn, whether selected by the user or loaded by the agent.

```sql
SELECT skill, uniqExact(properties.turn_id) AS turns, uniqExact(person_id) AS users
FROM events ARRAY JOIN JSONExtractArrayRaw(properties, 'skills') AS skill
WHERE event = 'agent:turn' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY skill ORDER BY turns DESC
```

### Reply feedback

Use the latest vote per reply to account for changes and withdrawals.

```sql
SELECT countIf(rating = 'up') AS helpful, countIf(rating = 'down') AS not_helpful
FROM (SELECT properties.turn_id AS turn_id, argMax(properties.rating, timestamp) AS rating
FROM events WHERE event = 'agent:feedback' AND timestamp >= now() - INTERVAL 30 DAY GROUP BY turn_id)
```

### Suggested questions

A cached question can appear on several visits. A fill means the user put it in the composer and may still edit or discard it.

```sql
SELECT countIf(event = 'agent:suggestion_generated') AS generated,
  round(sumIf(toFloat(properties.cost_usd), event = 'agent:suggestion_generated'), 4) AS model_usd,
  countIf(event = 'agent:suggestion_shown') AS shown,
  countIf(event = 'agent:suggestion_used') AS filled,
  round(100 * filled / nullIf(shown, 0), 1) AS fill_pct
FROM events WHERE event IN ('agent:suggestion_generated', 'agent:suggestion_shown', 'agent:suggestion_used')
  AND timestamp >= now() - INTERVAL 30 DAY
```
