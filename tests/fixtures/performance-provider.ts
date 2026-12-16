// Only aliased in the isolated, local performance build. Keep the real
// availability checks and replace just the outbound DataForSEO request.
export * from "../../src/server/lib/provider-access";

export async function getDataforseoFetch(): Promise<typeof fetch> {
  return async (input) => {
    const path = new URL(input instanceof Request ? input.url : input).pathname;
    const claude = path.includes("/claude/");
    const model = claude ? "claude-sonnet-5" : "gpt-5";
    function reply(result: unknown) {
      return Response.json({
        status_code: 20000,
        tasks: [
          {
            status_code: 20000,
            path: path.slice(1).split("/"),
            cost: 0,
            result: [result],
          },
        ],
      });
    }
    if (path.endsWith("/llm_responses/models"))
      return reply({ model_name: model });
    if (path.endsWith("/llm_responses/live")) {
      await delay(claude ? 250 : 2500);
      return reply({
        model_name: model,
        items: [
          {
            type: "message",
            sections: [{ text: claude ? "Early answer" : "Later answer" }],
          },
        ],
      });
    }
    throw new Error("Unexpected provider call in the performance build");
  };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
