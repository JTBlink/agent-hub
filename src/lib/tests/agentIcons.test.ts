import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  AGENT_ICON_KEYS,
  getAgentIconSrc,
  resolveAgentIconKey,
} from "../agentIcons";
import { herdrAgentKind } from "../automationAgents";
import { herdrAgents } from "../terminalAgents";

it("has an icon for every built-in Agent in settings", () => {
  const adapters = readFileSync("src-tauri/src/core/tool_adapters.rs", "utf8");
  const keys = [...adapters.matchAll(/\bkey: "([^"]+)"\.into\(\)/g)].map(
    (match) => match[1],
  );
  expect(keys.length).toBeGreaterThan(50);
  expect(keys.filter((key) => !AGENT_ICON_KEYS.includes(key))).toEqual([]);
});

it("gives every launch name the icon of the Agent it starts", () => {
  for (const key of AGENT_ICON_KEYS) {
    expect(resolveAgentIconKey(key)).toBe(key);
    expect(getAgentIconSrc(key)).toBeTruthy();
    const kind = herdrAgentKind(key);
    if (kind) expect(resolveAgentIconKey(kind)).toBe(key);
  }
  for (const agent of herdrAgents)
    expect(resolveAgentIconKey(agent.id)).toBe(agent.toolKey);
});

it.each([
  ["claude-code", "claude_code"],
  ["cn", "continue"],
  ["cursor-agent", "cursor"],
  ["cursor-cli", "cursor"],
  ["gemini-cli", "gemini_cli"],
  ["github-copilot", "github_copilot"],
  ["kiro-cli", "kiro"],
  ["vibe", "mistral_vibe"],
])("recognises the reported name %s", (name, key) => {
  expect(resolveAgentIconKey(name)).toBe(key);
  expect(getAgentIconSrc(name)).toBe(getAgentIconSrc(key));
});

it("leaves an unknown Agent without an icon", () => {
  expect(getAgentIconSrc("zsh")).toBeNull();
});
