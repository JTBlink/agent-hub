import { expect, it } from "vitest";
import {
  agentLaunchSchemes,
  launchShortcuts,
  selectedLaunchScheme,
  shortcutSelected,
  toggleLaunchShortcut,
  withAgentLaunchSchemes,
  type AgentLaunchSnapshot,
} from "./agentLaunchConfig";

it("toggles the Codex update option without removing other config overrides or matching the prompt", () => {
  const option = launchShortcuts.codex.find(
    ({ label }) => label === "skipStartupUpdate",
  )!.flag;
  const command = `codex -c model_reasoning_effort=high -- ${option}`;
  expect(shortcutSelected(command, option)).toBe(false);
  const enabled = toggleLaunchShortcut(command, option);
  expect(enabled).toBe(
    `codex -c model_reasoning_effort=high ${option} -- ${option}`,
  );
  expect(shortcutSelected(enabled, option)).toBe(true);
  expect(toggleLaunchShortcut(enabled, option)).toBe(
    `codex -c model_reasoning_effort=high  -- ${option}`,
  );
});

it.each([
  "-c 'check_for_update_on_startup=false'",
  '"-c" check_for_update_on_startup="false"',
])("recognizes the saved Codex update option %s as active", (savedOption) => {
  const option = "-c check_for_update_on_startup=false";
  const customCommand = `codex-wrapper -c 'note=keep this'`;
  const savedCommand = `${customCommand} ${savedOption}`;

  expect(shortcutSelected(savedCommand, option)).toBe(true);
  expect(toggleLaunchShortcut(savedCommand, option)).toBe(customCommand);
});

it("adds the Codex update option before an existing instruction comment", () => {
  const option = "-c check_for_update_on_startup=false";
  const comment = `# "-c" check_for_update_on_startup="false"`;
  const command = `codex-wrapper ${comment}`;

  expect(shortcutSelected(command, option)).toBe(false);
  expect(toggleLaunchShortcut(command, option)).toBe(
    `codex-wrapper ${option} ${comment}`,
  );
});

it("keeps nonbreaking spaces inside existing launch arguments", () => {
  const option = "-c check_for_update_on_startup=false";
  const command =
    'codex-wrapper note\u00a0-c check_for_update_on_startup="false"';

  expect(shortcutSelected(command, option)).toBe(false);
  expect(toggleLaunchShortcut(command, option)).toBe(`${command} ${option}`);
});

it("preserves a trailing escaped space when adding and removing the update option", () => {
  const option = "-c check_for_update_on_startup=false";
  const command = "codex-wrapper note\\ ";
  const enabled = `${command} ${option}`;

  expect(toggleLaunchShortcut(command, option)).toBe(enabled);
  expect(toggleLaunchShortcut(enabled, option)).toBe(command);
});

it("derives one implicit default and dynamically resolves stable scheme references", () => {
  const snapshot: AgentLaunchSnapshot = {
    revision: "initial",
    document: { schema_version: 2, default_agent: "codex", schemes: {} },
    defaults: { codex: "codex --dangerously-bypass-approvals-and-sandbox" },
  };
  expect(agentLaunchSchemes(snapshot, "codex").items).toHaveLength(1);
  snapshot.document = withAgentLaunchSchemes(snapshot.document, "codex", {
    default_id: "custom",
    items: [
      { id: "default", name: "Automatic", instruction: "codex" },
      { id: "custom", name: "Custom", instruction: "codex-yolo" },
    ],
  });
  expect(selectedLaunchScheme(snapshot, "codex")?.instruction).toBe(
    "codex-yolo",
  );
  expect(selectedLaunchScheme(snapshot, "codex", "default")?.instruction).toBe(
    "codex",
  );
  snapshot.document.schemes!.codex.items.pop();
  expect(selectedLaunchScheme(snapshot, "codex", "custom")).toBeUndefined();
});

it("migrates untouched unknown legacy Agents when writing one Agent's schemes", () => {
  const document = withAgentLaunchSchemes(
    {
      schema_version: 1,
      default_agent: "codex",
      instructions: { future: "future-agent --continue" },
    },
    "codex",
    {
      default_id: "first",
      items: [{ id: "first", name: "Automatic", instruction: "codex-yolo" }],
    },
  );
  expect(document.schema_version).toBe(2);
  expect(document.instructions).toBeUndefined();
  expect(document.schemes?.future.items[0].instruction).toBe(
    "future-agent --continue",
  );
});
