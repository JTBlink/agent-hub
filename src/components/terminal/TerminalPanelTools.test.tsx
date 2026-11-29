// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TerminalPanelTools } from "./TerminalPanelTools";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
let host: HTMLDivElement;
let root: Root;
const upgrade = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render(
  busy = false,
  hasTerminal = true,
  onProjectSkills?: () => void,
  updateVersion: string | undefined = "1.2.3",
) {
  await act(async () =>
    root.render(
      <TerminalPanelTools
        hasTerminal={hasTerminal}
        herdrBusy={busy}
        updateVersion={updateVersion}
        onProjectSkills={onProjectSkills}
        canSplit

        onHerdrUpgrade={upgrade}
        onSplit={() => {}}
      />,
    ),
  );
}
const items = () => [
  ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
];

it("omits the separate Herdr launch shortcut", async () => {
  await render();
  expect(host.querySelector('[aria-label="Herdr"]')).toBeNull();
});

it("offers an available update as a separate button", async () => {
  await render();
  const update = host.querySelector<HTMLButtonElement>(
    'button[aria-label="terminal.herdrUpdateAvailable"]',
  )!;
  await act(async () => update.click());
  expect(upgrade).toHaveBeenCalledOnce();
});

it("opens project skills from the right menu without requiring a terminal", async () => {
  const openSkills = vi.fn();
  await render(false, false, openSkills);
  expect(host.textContent).not.toContain("worktree.projectSkills");
  const more = host.querySelector<HTMLButtonElement>(
    '[aria-label="common.more"]',
  )!;
  expect(more.disabled).toBe(false);
  await act(async () => more.click());
  const skills = items().find(
    (item) => item.textContent === "worktree.projectSkills",
  )!;
  await act(async () => skills.click());
  expect(openSkills).toHaveBeenCalledOnce();
  expect(document.querySelector('[role="menu"]')).toBeNull();
});
