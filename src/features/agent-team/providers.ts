import {
  sessionProviders,
  terminalProvider,
  type HerdrAgent,
} from "../../lib/terminalAgents";

export const agentOptions = sessionProviders.map(
  ({ id, label }): [string, string] => [id, label],
);
// Remote agents must never use a local transcript or local provider credentials.
export function provider(tool: HerdrAgent, remote = false) {
  const entry = terminalProvider(tool);
  return {
    ...entry,
    native: !remote && !!entry.native,
    history: !remote && !!entry.history,
  };
}
export const matchesProvider = (tool: HerdrAgent, app: string | null) =>
  provider(tool).coreKind === (app === "claude-code" ? "claude" : app);
