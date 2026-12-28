import { describe, it } from "vitest";
import { RuleTester } from "oxlint/plugins-dev";
import plugin from "./index.mjs";

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester({
  languageOptions: { parserOptions: { lang: "ts" } },
});

// Exercise the real server middleware and imported key builder without
// running the app. The key must carry the ID, even when it is renamed.
const trend = (key: string, data = "input") => `
  import { getAiVisibilityTrend as read } from "@/serverFunctions/ai-visibility";
  import { aiVisibilityKey } from "@/client/features/ai-visibility/shared";
  function options(input, otherId, makeKey) {
    const { projectId: owner } = input;
    return { queryKey: ${key}, queryFn: () => read({data: ${data}}) };
  }
`;

tester.run("project-query-key", plugin.rules["project-query-key"], {
  valid: [
    trend(
      '[...aiVisibilityKey(owner), "trend", input.days]',
      "{ ...input.filters, projectId: input.projectId }",
    ),
    trend('["trend", input]'),
    `
      import { keywordResearchQueryFn as search, buildKeywordResearchQueryKey as key } from "@/client/features/keywords/hooks/useKeywordResearchData";
      const options = request => ({
        queryKey: key(request),
        queryFn: () => search(request),
      });
    `,
  ],
  invalid: [
    {
      code: trend(
        '["trend", owner, input.filters]',
        "{ projectId: owner, ...input.filters }",
      ),
      errors: [{ message: /projectId after/ }],
    },
    {
      code: trend(
        '["trend", input.days]',
        "input.days ? { projectId: owner } : { projectId: otherId }",
      ),
      errors: [{ message: /Include the project ID/ }],
    },
    {
      code: trend('input.days ? ["trend", owner] : ["all", ...input.tags]'),
      errors: 1,
    },
    {
      code: trend('[...aiVisibilityKey(otherId), "trend", input.days]'),
      errors: 1,
    },
    {
      code: trend("makeKey(owner)"),
      errors: [{ message: /Include the project ID/ }],
    },
    {
      code: `
        import { getProjectAccess } from "@/serverFunctions/projects";
        const options = input => ({
          queryKey: ["access"],
          queryFn: () => getProjectAccess({ data: { ...input } }),
        });
      `,
      errors: [
        { message: /Include the project ID passed to getProjectAccess/ },
      ],
    },
    {
      code: `
        import { keywordResearchQueryFn as search } from "@/client/features/keywords/hooks/useKeywordResearchData";
        const key = request => ["research", request.keywords] as const;
        const options = request => {
          const queryFn = () => search(request);
          return {queryKey: key(request), queryFn};
        };
      `,
      errors: [
        { message: /Include the project ID passed to researchKeywords/ },
      ],
    },
  ],
});

const batch = `
  import { db as outer } from "@/db";
  import { runBatch as commit } from "@/db/runBatch";
`;

tester.run("batch-transaction", plugin.rules["batch-transaction"], {
  valid: [
    batch +
      "outer.select(); commit(tx => rows.map(row => tx.insert(table).values(row)));",
  ],
  invalid: [
    {
      code:
        batch +
        "const build = tx => rows.map(row => outer.insert(table).values(row)); commit(build);",
      errors: 1,
    },
  ],
});

tester.run("staff-imports", plugin.rules["staff-imports"], {
  valid: [`import { AccountService } from "@/server/features/account";`],
  invalid: [
    `import { StaffAccountService } from "@/server/features/staff/StaffAccountService";`,
    `const load = () => import("@/server/features/staff/staffMcp");`,
    `export * from "@/server/features/staff/staffSite";`,
  ].map((code) => ({ code, errors: [{ message: /staff sign-in/ }] })),
});
