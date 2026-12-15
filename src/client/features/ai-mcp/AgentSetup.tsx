import { useEffect, useEffectEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon, CheckIcon } from "@phosphor-icons/react";
import { AgentSetupPanel } from "./AgentSetupPanel";
import { ONE_CLICK_INSTALLS } from "./agentInstalls";
import { getAgentSetupPrompt } from "./agentSetupPrompt";
import { WizardFooter } from "@/client/features/onboarding/WizardFooter";
import { Btn, btnClass, CopyButton } from "@/client/components/optic";
import { captureClientEvent } from "@/client/lib/posthog";
import { getOnboardingAgent } from "@/serverFunctions/onboarding";

export function AgentSetup({
  onConnected,
  onFinish,
  onBack,
}: {
  onConnected: () => void;
  onFinish: () => void;
  onBack: () => void;
}) {
  const { data: connection } = useQuery({
    queryKey: ["onboardingAgent"],
    queryFn: () => getOnboardingAgent(),
    refetchInterval: (query) => (query.state.data ? false : 3_000),
  });

  // Manual connections don't complete onboarding through the OAuth callback.
  // Save once on confirmation, without navigating away from the first task.
  const connected = Boolean(connection);
  const saveCompletion = useEffectEvent(onConnected);
  useEffect(() => {
    if (connected) saveCompletion();
  }, [connected]);

  return (
    <div>
      {connection ? (
        <FirstTask {...connection} />
      ) : (
        <>
          <h1 className="o-ob-title">Connect your agent</h1>
          <p className="o-ob-lede">
            When connected to OpenSEO, your agent can perform complex SEO tasks.
          </p>
          <AgentSetupPanel
            prompt={getAgentSetupPrompt(window.location.origin)}
          />
        </>
      )}
      <div className="o-ob-agent-foot">
        <WizardFooter
          onBack={connection ? undefined : onBack}
          continueAction={
            <Btn variant="quiet" onClick={onFinish}>
              Go to dashboard <ArrowRightIcon aria-hidden />
            </Btn>
          }
        />
      </div>
    </div>
  );
}

function FirstTask({
  webChat,
  domain,
}: NonNullable<Awaited<ReturnType<typeof getOnboardingAgent>>>) {
  const chat = ONE_CLICK_INSTALLS.find(({ agent }) => agent === webChat);
  const question = `What’s the most impactful SEO change I can make to ${domain ?? "my site"}?`;
  const prompt = `${question}\n\nUse my OpenSEO data and, if available, the SEO Coach skill.`;

  return (
    <>
      <p className="o-ob-connected" role="status">
        <CheckIcon className="size-5 text-(--o-good)" aria-hidden />
        {chat ? `Connected to ${chat.name}` : "Your agent is connected"}
      </p>
      <h1 className="o-ob-title">Now try it out</h1>
      <p className="o-ob-question">{question}</p>
      <div className="mt-6 flex flex-col">
        {chat ? (
          <a
            className={btnClass("primary", "lg")}
            href={chat.newChatUrl(prompt)}
            target="_blank"
            rel="noreferrer"
            onClick={() =>
              captureClientEvent("onboarding:open_in_agent_click", {
                agent: chat.agent,
              })
            }
          >
            <chat.Icon aria-hidden />
            Open in {chat.name}
          </a>
        ) : (
          <CopyButton
            variant="primary"
            size="lg"
            value={prompt}
            label="Copy prompt"
            successMessage="Prompt copied"
            onCopy={() => captureClientEvent("onboarding:agent_prompt_copy")}
          />
        )}
      </div>
    </>
  );
}
