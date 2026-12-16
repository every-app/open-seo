import { CopyPromptButton } from "@/components/add-to-agent-links";

function sendToAgentPrompt(url: string) {
  return `OpenSEO is an open source tool for SEO and AI visibility.

Read this post and tell me whether it makes sense for my workflow: ${url}`;
}

export function SendToAgent({ url }: { url: string }) {
  return (
    <div className="not-prose my-8 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-fd-border bg-fd-card p-4">
      <div>
        <p className="text-base font-semibold text-fd-foreground">
          Send this to your agent
        </p>
        <p className="mt-1 text-sm text-fd-muted-foreground">
          Your agent reads this post and tells you if it fits your workflow.
        </p>
      </div>
      <CopyPromptButton prompt={sendToAgentPrompt(url)} label="Copy prompt" />
    </div>
  );
}
