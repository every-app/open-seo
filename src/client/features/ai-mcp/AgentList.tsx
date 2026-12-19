import {
  ClaudeIcon,
  GrokIcon,
  HermesIcon,
  OpenAIIcon,
  OpenClawIcon,
} from "./AgentIcons";

const AGENTS = [
  { name: "Claude Code", Icon: ClaudeIcon },
  { name: "ChatGPT", Icon: OpenAIIcon },
  { name: "Grok Bot", Icon: GrokIcon },
  { name: "Hermes", Icon: HermesIcon },
  { name: "OpenClaw", Icon: OpenClawIcon },
];

export function AgentList() {
  // Set as one sentence rather than a row of chips, so it wraps between words
  // and "any MCP client" never sits alone on a second line.
  return (
    <p className="o-agent-list">
      {AGENTS.map(({ name, Icon }) => (
        <span key={name}>
          <Icon className="size-4" />
          {name}
        </span>
      ))}
      <span>or any MCP client</span>
    </p>
  );
}
