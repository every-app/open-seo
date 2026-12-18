import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatReference } from "@/types/schemas/agent";

type Draft = { text: string; replyTo?: ChatReference };

export function useChatDraft(projectId: string) {
  const client = useQueryClient();
  const navigate = useNavigate({ from: "/agent" });
  const initialRequest = useLocation({
    select: ({ state }) =>
      state.agentRequest?.projectId === projectId
        ? state.agentRequest.text
        : undefined,
  });
  const field = useRef<HTMLTextAreaElement>(null);
  // Keep unsent text in this tab's cache when switching projects.
  const [draft, setDraft] = useState<Draft>(() =>
    initialRequest
      ? { text: initialRequest }
      : (client.getQueryData<Draft>(["agentDraft", projectId]) ?? { text: "" }),
  );
  useEffect(() => {
    client.setQueryData(["agentDraft", projectId], draft);
  }, [client, projectId, draft]);

  // Back should restore the current draft, not replay Investigate.
  useEffect(() => {
    if (!initialRequest) return;
    void navigate({
      replace: true,
      search: true,
      resetScroll: false,
      state: (state) => ({ ...state, agentRequest: undefined }),
    });
  }, [initialRequest, navigate]);

  const reply = useCallback(({ id, question }: ChatReference, focus = true) => {
    setDraft(({ text }) => ({
      text,
      replyTo: { id, question: question.slice(0, 180) },
    }));
    if (focus) field.current?.focus({ preventScroll: true });
  }, []);
  return {
    field,
    reply,
    draft: draft.text,
    replyTo: draft.replyTo,
    setDraft: (text: string) => setDraft((current) => ({ ...current, text })),
    clearReply: () => setDraft({ text: draft.text }),
    clear: () => setDraft({ text: "" }),
    restore: () =>
      setDraft((current) =>
        current.text || current.replyTo ? current : draft,
      ),
  };
}
