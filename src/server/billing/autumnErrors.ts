// The SDK throws 4xx responses with the raw response body attached. Autumn
// answers an unknown customer with 404 `customer_not_found`, a reused lockId
// with 409 `lock_already_exists`, and a finalize for a lock it no longer
// holds with a 400 whose message starts "Lock not found" (the code is the
// generic invalid_request).
export function errorBodyIncludes(error: unknown, text: string) {
  return (
    error instanceof Error &&
    "body" in error &&
    typeof error.body === "string" &&
    error.body.includes(text)
  );
}
