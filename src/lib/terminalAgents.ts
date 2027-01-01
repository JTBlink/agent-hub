import registry from "./agentProviders.json";
export type HerdrAgent = keyof typeof registry;
const keys = Object.keys(registry) as HerdrAgent[];
export const sessionProviders = keys.map((id) => ({
  id,
  label: registry[id].label,
  toolKey: registry[id].toolKey,
}));

export const herdrAgents = sessionProviders.filter(
  ({ id }) => !("chatOnly" in registry[id]),
);

// HC hosting is common to all launchers. Extra protocols must be explicitly declared.
export function terminalProvider(id: HerdrAgent) {
  const entry = registry[id];
  return {
    coreKind: entry && "coreKind" in entry ? entry.coreKind : id,
    acp: entry && "acpArgs" in entry,
    history: entry && "history" in entry ? entry.history : undefined,
    native: entry && "native" in entry ? entry.native : undefined,
    label: entry?.label ?? id,
    skillKey: entry?.toolKey ?? id,
  };
}

export const herdrAgentLabel = (agent: HerdrAgent) =>
  terminalProvider(agent).label;

/** Launchable Agent kinds use the same installed-tool evidence in every entrypoint. */
export const installedTerminalAgents = (
  tools: readonly { key: string; installed: boolean }[],
) =>
  herdrAgents.filter((agent) =>
    tools.some((tool) => tool.key === agent.toolKey && tool.installed),
  );

/** Keep the launch choice and its menu icon aligned, including installed fallbacks. */
export const defaultTerminalAgent = (
  choices: ReadonlyArray<(typeof herdrAgents)[number]>,
  key: string,
) =>
  choices.find((choice) => choice.toolKey === key || choice.id === key) ??
  choices[0];
