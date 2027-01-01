import { sessionProviders } from "../../../src/lib/terminalAgents";
import type { Member } from "./agentData";

// The interactive preview has a local catalog and never queries model accounts.
export const examples: Record<string, string[]> = {
  codex: [
    "GPT-6.3-Astra",
    "GPT-6.2-Astra",
    "GPT-6.2-Sol",
    "GPT-6.1 Terra",
    "GPT-6.1-Sol",
    "GPT-6-Luna",
  ],
  claude: ["Claude Opus", "Claude Sonnet", "Claude Haiku"],
  opencode: ["OpenCode 默认模型"],
  hermes: ["Hermes 默认模型"],
  gemini: ["Gemini Pro", "Gemini Flash"],
  cursor: ["Cursor Auto"],
};
export const levels = ["Low", "Medium", "High", "Extra High"];
export type ModelChoice = {
  agent: string;
  model: string;
  level: number;
  fast: boolean;
};
export function defaultChoice(person: Member): ModelChoice {
  const agent =
    sessionProviders.find((p) => p.label === person.tool)?.id ?? "codex";
  return {
    agent,
    model: examples[agent]?.[0] ?? person.tool,
    level: 0,
    fast: false,
  };
}
export function modelLabel(choice: ModelChoice) {
  return [
    choice.model,
    choice.agent === "codex" && levels[choice.level],
    choice.fast && "Fast",
  ]
    .filter(Boolean)
    .join(" ");
}
