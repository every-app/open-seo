import { createContext, useContext, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { ThumbsDownIcon, ThumbsUpIcon } from "@phosphor-icons/react";
import { Btn } from "@/client/components/optic";
import { rateAgentReply } from "@/serverFunctions/agent";
import { AgentRating, type Turn } from "@/types/schemas/agent";

type Vote = Pick<Turn, "id" | "rating">;

// Keep the live conversation and search jumps in sync without refetching history.
function useFeedback(projectId: string) {
  const [saved, setSaved] = useState(new Map<string, AgentRating | null>());
  const vote = useMutation({
    mutationFn: (input: Vote) =>
      rateAgentReply({ data: { projectId, ...input } }),
    onSuccess: (_, { id, rating }) =>
      setSaved((prev) => new Map(prev).set(id, rating)),
  });
  return { saved, vote };
}

const FeedbackContext = createContext<ReturnType<typeof useFeedback> | null>(
  null,
);

export function FeedbackProvider({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const feedback = useFeedback(projectId);
  return (
    <FeedbackContext.Provider value={feedback}>
      {children}
    </FeedbackContext.Provider>
  );
}

export function Feedback({ id, rating }: Vote) {
  const feedback = useContext(FeedbackContext);
  if (!feedback) throw new Error("Missing feedback provider");
  const { saved, vote } = feedback;
  const current =
    vote.isPending && vote.variables.id === id
      ? vote.variables.rating
      : saved.has(id)
        ? saved.get(id)
        : rating;
  return (
    [
      [AgentRating.Up, "Helpful", ThumbsUpIcon],
      [AgentRating.Down, "Not helpful", ThumbsDownIcon],
    ] as const
  ).map(([value, label, Icon]) => (
    <Btn
      key={value}
      variant="quiet"
      size="sm"
      className="o-icon-btn"
      aria-label={label}
      title={label}
      aria-pressed={current === value}
      disabled={vote.isPending}
      onClick={() =>
        vote.mutate({ id, rating: current === value ? null : value })
      }
    >
      <Icon weight={current === value ? "fill" : "regular"} />
    </Btn>
  ));
}
