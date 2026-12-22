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
      projectId: "p1",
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
            {
              ...save,
              url: "/saved",
              report: { ...save.report, title: "First draft" },
            },
            { ...save, url: "/saved" },
            { ...save, url: "/other" },
            { ...sources, failed: true },
            { ...save, failed: true, url: "/failed" },
            { ...save, startedAt: Date.now(), url: "/pending" },
          ],
        },
      ],
    }),
  );
  expect(html).toContain("Working for 2m 5s");
  expect(html).not.toContain("First draft");
  expect(html).toContain("Site audit");
  expect(html).not.toContain("Update project context");
  expect(html).not.toContain(sources.title);
  expect(html).not.toContain("Failed");
  expect(html.match(/href="[^"]+"/g)).toEqual([
    'href="/saved"',
    'href="/other"',
  ]);
});

it("offers to continue a partial answer only when sending is available", () => {
  const turn = {
    id: crypto.randomUUID(),
    position: 1,
    startedAt: null,
    updatedAt: new Date().toISOString(),
    question: "Audit my site",
    answer: "The homepage has two titles.",
    rating: null,
    error: "INSUFFICIENT_CREDITS",
    status: TurnStatus.Failed,
    activity: [],
  };
  const render = (retry?: () => void) =>
    renderToStaticMarkup(
      createElement(Conversation, {
        projectId: "p1",
        turns: [turn],
        reply: vi.fn(),
        retry,
      }),
    );
  const blocked = render();
  expect(blocked).toContain(turn.answer);
  expect(blocked).not.toContain("Continue");
  expect(render(vi.fn())).toContain("Continue");
});
