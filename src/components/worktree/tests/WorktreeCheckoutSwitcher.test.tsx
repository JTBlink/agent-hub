// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { expect, it, vi } from "vitest";
import { setCurrentHerdrSession } from "../../../features/herdr/lib/currentHerdrSession";
import { WorktreeCheckoutSwitcher } from "../WorktreeCheckoutSwitcher";

const checkouts = ["/projects/demo", "/worktrees/fix", "/worktrees/idle"];
const worktreeOptions = checkouts.map((worktreePath) => ({
  value: worktreePath,
  label: worktreePath,
  disabled: false,
  projectId: "demo",
  worktreePath,
}));

vi.mock("../../../context/AppContext", () => ({
  useApp: () => ({ projects: [] }),
}));
vi.mock("../../../hooks/useWorkspaceSelection", () => ({
  useWorkspaceSelection: () => ({
    project: { id: "demo", name: "Demo", path: checkouts[0] },
    path: checkouts[0],
    value: checkouts[0],
    worktrees: [],
    worktreeOptions,
    refresh: async () => {},
  }),
}));
vi.mock("../../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("lists only the checkouts open in the side panel's HC session and keeps the current one", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const membership = vi.fn(() => [
    {
      name: "default",
      label: "default",
      opened: ["/worktrees/fix/src"],
      main_checkouts: ["/projects/demo"],
    },
  ]);
  mockIPC((command) =>
    command === "herdr_project_sessions" ? membership() : [],
  );
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const toggle = () =>
    act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          'button[aria-label="worktree.selectWorktree"]',
        )!
        .click(),
    );
  const options = () =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>("[role=option]"),
      (option) => option.textContent,
    );
  try {
    await act(async () => root.render(<WorktreeCheckoutSwitcher />));
    await act(async () => setCurrentHerdrSession("default"));
    await toggle();
    expect(options()).toEqual(["demo", "fix"]);
    await toggle();
    // Without a confirmed side panel session, no checkout is hidden.
    await act(async () => setCurrentHerdrSession(undefined));
    await toggle();
    expect(options()).toEqual(["demo", "fix", "idle"]);
  } finally {
    await act(async () => root.unmount());
    setCurrentHerdrSession(undefined);
    host.remove();
    clearMocks();
    vi.unstubAllGlobals();
  }
});
