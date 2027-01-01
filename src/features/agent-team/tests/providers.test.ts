import { expect, it } from "vitest";
import { sessionProviders } from "../../../lib/terminalAgents";
import { provider, matchesProvider, agentOptions } from "../providers";
import { plan } from "../dispatch";
import { defaultOptions, emptyProfile, generalChat } from "../model";

it("uses the same HC launcher identities for profiles, local and remote panes", () => {
  expect(agentOptions.map(([key]) => key)).toEqual(
    sessionProviders.map((a) => a.id),
  );
  for (const { id, toolKey } of sessionProviders) {
    expect(provider(id, true)).toMatchObject({
      history: false,
      native: provider(id).native,
      skillKey: toolKey,
    });
    expect(matchesProvider(id, provider(id).coreKind)).toBe(true);
    expect(matchesProvider(id, null)).toBe(false);
  }
  expect(matchesProvider("claude_teams", "claude-code")).toBe(true);
  expect(matchesProvider("hermes", "opencode")).toBe(false);
});
it.each(sessionProviders)(
  "only tags supported local transcripts and refuses unsupported native routes for $id",
  ({ id }) => {
    const person = { ...emptyProfile("test"), tool: id };
    const input = {
      owner: person.id,
      people: [person],
      turn: crypto.randomUUID(),
      project: { id: generalChat, name: "General", path: "" },
      options: defaultOptions,
      body: "test",
    };
    const t = (key: string) => key;
    const structured = ["codex", "claude"].includes(id);
    if (id !== "custom_acp")
      expect(plan(input, t)[0].prompt.startsWith("[AgentHub:")).toBe(
        structured,
      );
    const native = () => plan({ ...input, native: true }, t);
    if (id !== "claude_teams")
      expect(native()[0].prompt).not.toContain("[AgentHub:");
    else expect(native).toThrow("changed");
    const task = () => plan({ ...input, native: true, task: true }, t);
    if (provider(id).native) expect(task).not.toThrow();
    else expect(task).toThrow("changed");
  },
);
