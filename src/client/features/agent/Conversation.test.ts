import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { TurnStatus } from "@/types/schemas/agent";
import { Conversation } from "./Conversation";

vi.mock("@/serverFunctions/agent", () => ({}));

it("shows only saved report cards below the response when progress is collapsed", () => {
  const sources = { title: "Get AI visibility sources", url: "/sources" };
  const save = {
    title: "Save report",
    changesProject: true,
    report: { title: "Site audit", savedAt: Date.now() },
  };
  const html = renderToStaticMarkup(
    createElement(Conversation, {
      retry: vi.fn(),
      reply: vi.fn(),
      turns: [
        {
          id: crypto.randomUUID(),
          position: 1,
          startedAt: new Date(Date.now() - 125000).toISOString(),
          updatedAt: new Date().toISOString(),
          question: "Audit my site",
          answer: "",
          rating: null,
          error: null,
          status: TurnStatus.Running,
          activity: [
            sources,
            {
              title: "Update project context",
              changesProject: true,
              url: "/context",
            },
            { ...save, url: "/saved" },
            { ...sources, failed: true },
            { ...save, failed: true, url: "/failed" },
            { ...save, startedAt: Date.now(), url: "/pending" },
          ],
        },
      ],
    }),
  );
  expect(html).toContain("Working for 2m 5s");
  expect(html).toContain("Site audit");
  expect(html).not.toContain("Update project context");
  expect(html).not.toContain(sources.title);
  expect(html).not.toContain("Failed");
  expect(html.match(/href="[^"]+"/g)).toEqual(['href="/saved"']);
});
