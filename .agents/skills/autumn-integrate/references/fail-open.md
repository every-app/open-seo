## Fail-Open Defaults

Autumn's SDKs include a **fail-open** mechanism that prevents your application from going down if Autumn is temporarily unreachable. When enabled, critical SDK methods return safe default responses instead of throwing errors.

## Why fail-open?

As a billing engine, Autumn sits in the critical path of your application. If your app calls `check()` to gate access to a feature, and Autumn is unreachable, that call would throw an error -- effectively blocking your users from accessing your product.

Fail-open ensures your users are never blocked by an Autumn outage. Usage that reaches Autumn is not dropped: Autumn queues it on its side and replays it, so balances catch up once Autumn recovers. See [What happens to tracked usage](#what-happens-to-tracked-usage).

If you run the [edge cache](/documentation/edge-cache), checks keep working through an outage, answered from the last balances Autumn sent it.

## Behavior

Fail-open is **enabled by default**. When Autumn is unreachable (network errors, timeouts, or server errors returning 5XX status codes), the SDK returns safe defaults:

| Method | Default response | Effect |
|--------|-----------------|--------|
| `check()` | `{ allowed: true }` | Users retain access to features |
| `track()` | `{ value: 0, balance: null }` | Your code keeps running. See [what happens to the usage event](#what-happens-to-tracked-usage) |

Customer and entity operations, including `customers.getOrCreate()`, `customers.get()`, `entities.get()`, and `entities.create()`, propagate errors even when fail-open is enabled. Only `check()` and `track()` return fail-open defaults.

When fail-open triggers, the SDK logs a prominent error to your console so you're immediately aware of the issue.

## What happens to tracked usage

Autumn does not silently drop usage events. When Autumn receives a `track()` request but can't apply it right away (for example, its balance store or database is temporarily unavailable, or your organization is being rate limited), Autumn queues the event on its side and replays it in the background. The SDK never fails open in this case, because Autumn still answers.

```mermaid
flowchart TD
    A["Your app calls track()"] --> B{"Does Autumn receive the request?"}
    B -->|Yes| C{"Can Autumn apply it now?"}
    C -->|Yes| D["Usage applied"]
    C -->|No| E["Autumn queues the event and replays it"]
    E --> F["202 response, balance applied on replay"]
    B -->|"No: network error or timeout"| G["SDK fails open and logs an error"]
```

Autumn responds with a `202` and `balance: null`, the same response as a [queued track](/documentation/customers/tracking-usage). The event is stored in Autumn's queue and replayed automatically. Balances catch up on their own once Autumn recovers, and you don't need to resend anything.

If the SDK gets no answer from Autumn (DNS failure, connection refused, or a timeout), or Autumn returns a `5XX`, the SDK returns `{ value: 0, balance: null }` so your code keeps running. It also logs the [fail-open error](#console-output), so the failure is never silent. Autumn can only replay events it received, so to handle these calls yourself, [disable fail-open](#disabling-fail-open) and catch the error.

## When fail-open triggers

Fail-open activates when the SDK encounters:

- **Server errors** -- Autumn returns a 5XX status code (500, 502, 503, etc.)
- **Network failures** -- DNS resolution failure, connection refused, connection reset
- **Timeouts** -- The request to Autumn times out

Fail-open does **not** activate for client errors (4XX). If you receive a 400 (bad request), 401 (unauthorized), or 404 (not found), those errors propagate normally since they indicate a problem with your integration, not an Autumn outage.

## Configuration

### Disabling fail-open

If you prefer strict error handling and want all Autumn errors to propagate:

<CodeGroup>
```typescript TypeScript
import { Autumn } from "@useautumn/sdk";

const autumn = new Autumn({
  secretKey: "sk_...",
  failOpen: false,
});
```

```python Python
# Coming soon
```
</CodeGroup>

### Detecting fail-open responses

When `check()` fails open, the response will have `allowed: true` with empty values:

```typescript
const result = await autumn.check({
  customerId: "cus_123",
  featureId: "messages",
});

// Normal response: allowed is based on actual balance
// Fail-open response: allowed is always true, customerId is ""
```

## Console output

When fail-open triggers, you'll see this in your server logs:

```
FATAL AUTUMN ERROR DETECTED; FAILING OPEN; LEARN MORE: https://docs.useautumn.com/docs/fail-open; STATUS PAGE: status.useautumn.com
  Operation: check | Status: 503 | Error: Server error
```

Monitor your logs for this message. If you see it, check [status.useautumn.com](https://status.useautumn.com) for ongoing incidents.

## SDK support

| SDK | Fail-open support |
|-----|------------------|
| `@useautumn/sdk` (TypeScript) | Supported |
| `autumn-python` (Python) | Coming soon |
| `autumn-js` (framework SDK) | Coming soon |
