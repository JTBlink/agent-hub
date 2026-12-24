// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { RenderTerminalToolbar } from "../../../../components/terminal/TerminalActionBar";
import type { useTerminalQuickToolbar } from "../../../../components/terminal/useTerminalQuickToolbar";
import type { ToolbarEntry } from "../../../../lib/terminalToolbar";
import { previewRemoteAgent, sendRemote } from "../api";
import { RemoteShortcutBar } from "../RemoteShortcutBar";

type Toolbar = Parameters<typeof useTerminalQuickToolbar>[0];
const toolbar = vi.hoisted(() => ({ options: undefined as unknown }));
vi.mock("../../../../components/terminal/useTerminalQuickToolbar", () => ({
  useTerminalQuickToolbar: (options: Toolbar) => {
    toolbar.options = options;
    const render: RenderTerminalToolbar = (pane) => (
      <nav data-actions={pane?.actions.join(",") ?? "none"} />
    );
    return { render, editor: null };
  },
}));
vi.mock("../api", () => ({
  previewRemoteAgent: vi.fn(),
  sendRemote: vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const machine = { id: "fixture-core", name: "build-machine", session: null };
const pane = {
  space: "sp1",
  tab: "tab",
  address: "t7",
  identity: "fixture-terminal",
  app: "claude-code",
};
const entry: ToolbarEntry = {
  id: "shortcut",
  action: "agent",
  label: "",
  icon: "",
  visible: true,
};
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  vi.clearAllMocks();
});

function mount(props: Partial<ComponentProps<typeof RemoteShortcutBar>> = {}) {
  const host = document.createElement("div");
  const root = createRoot(host);
  roots.push(root);
  const handlers = { onSpawn: vi.fn(), onError: vi.fn() };
  act(() =>
    root.render(
      <RemoteShortcutBar
        session="default"
        machine={machine}
        pane={pane}
        destination={{ placement: "tab", space: "sp1" }}
        canLaunch
        canSplit
        control={() => null}
        onShell={() => {}}
        onStop={() => {}}
        {...handlers}
        {...props}
      />,
    ),
  );
  const launch = (toolbar.options as Toolbar).onLaunch;
  return { host, launch, ...handlers };
}

test("shows the toolbar with and without an attached remote terminal", () => {
  const shown = mount();
  expect(shown.host.querySelector("nav")?.dataset.actions).toBe(
    "new_tab,split_right,split_down,copy,paste,close",
  );
  const blocked = mount({ canLaunch: false, canSplit: false });
  expect(blocked.host.querySelector("nav")?.dataset.actions).toBe(
    "copy,paste,close",
  );
  const empty = mount({ pane: undefined });
  expect(empty.host.querySelector("nav")?.dataset.actions).toBe("none");
});

test("sends a prompt to the selected terminal through the Core", async () => {
  const { launch, onError } = mount();
  await launch(entry, { kind: "prompt", prompt: "continue" });
  expect(sendRemote).toHaveBeenCalledExactlyOnceWith(
    "default",
    machine,
    pane,
    "prompt",
    "continue",
  );
  expect(onError).toHaveBeenLastCalledWith("");
});

test("tells the person which terminal a refused shortcut needs", async () => {
  const { launch, onError } = mount();
  await launch(entry, { kind: "command", command: "npm test" });
  expect(sendRemote).not.toHaveBeenCalled();
  expect(onError).toHaveBeenLastCalledWith("herdr.remote.selectShell");
});

test("starts an Agent tab only while the machine accepts launches", async () => {
  const preview = { argv: ["claude"], directory: "/srv" };
  vi.mocked(previewRemoteAgent).mockResolvedValue(preview);
  const ready = mount();
  await ready.launch(entry, { kind: "agent", agent: "claude" });
  expect(ready.onSpawn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      destination: { placement: "tab", space: "sp1" },
      agent: {
        ...preview,
        selection: { agent: "claude", scheme: undefined, prompt: undefined },
      },
    }),
  );
  const blocked = mount({ canLaunch: false });
  await blocked.launch(entry, { kind: "agent", agent: "claude" });
  expect(blocked.onSpawn).not.toHaveBeenCalled();
  expect(blocked.onError).toHaveBeenLastCalledWith(
    "terminalToolbar.unavailable",
  );
});
