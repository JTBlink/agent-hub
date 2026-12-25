import type { Terminal } from "@xterm/xterm";
import { beforeEach, expect, it, vi } from "vitest";
import {
  createTerminalRenderer,
  LIVE_RENDERER_BUDGET,
} from "../terminalRenderer";

const gpu = vi.hoisted(() => ({
  live: [] as string[],
  built: [] as string[],
  next: "",
}));
vi.mock("@xterm/addon-webgl", () => ({
  WebglAddon: class {
    name = gpu.next;
    constructor() {
      gpu.built.push(this.name);
      gpu.live.push(this.name);
    }
    onContextLoss() {}
    dispose() {
      gpu.live.splice(gpu.live.indexOf(this.name), 1);
    }
  },
}));

function pane(name: string) {
  const terminal = {
    rows: 24,
    refresh: vi.fn(),
    loadAddon: vi.fn(),
  };
  const renderer = createTerminalRenderer(terminal as unknown as Terminal);
  return {
    terminal,
    show() {
      gpu.next = name;
      renderer.setVisible(true);
    },
    hide: () => renderer.setVisible(false),
    dispose: renderer.dispose,
  };
}

/** Lets the deferred trim of hidden renderers run. */
const settle = () => Promise.resolve();
const panes: Array<ReturnType<typeof pane>> = [];
const open = (name: string) => {
  const created = pane(name);
  panes.push(created);
  return created;
};

beforeEach(() => {
  for (const created of panes.splice(0)) created.dispose();
  gpu.built.length = 0;
});

it("switches back to a recent tab without rebuilding its renderer", () => {
  const a = open("a");
  const b = open("b");
  a.show();
  a.hide();
  b.show();
  b.hide();
  a.show();
  expect(gpu.built).toEqual(["a", "b"]);
  expect(gpu.live).toEqual(["a", "b"]);
});

it("releases the tab hidden longest ago beyond the renderer budget", async () => {
  const names = Array.from({ length: LIVE_RENDERER_BUDGET + 1 }, (_, index) =>
    String(index),
  );
  const tabs = names.map(open);
  tabs[0].show();
  tabs[0].hide();
  tabs[1].show();
  tabs[1].hide();
  // Tab 0 is now the most recently shown hidden tab.
  tabs[0].show();
  tabs[0].hide();
  for (const tab of tabs.slice(2)) {
    tab.show();
    tab.hide();
  }
  await settle();
  expect(gpu.live).toHaveLength(LIVE_RENDERER_BUDGET);
  expect(gpu.live).not.toContain("1");
  expect(gpu.live).toContain("0");
  tabs[1].show();
  expect(gpu.built.filter((name) => name === "1")).toHaveLength(2);
});

it("keeps the tab being shown when the one before it hides first", async () => {
  // One tab on screen and the rest hidden exactly fill the budget.
  const tabs = Array.from({ length: LIVE_RENDERER_BUDGET }, (_, index) =>
    open(String(index)),
  );
  for (const tab of tabs.slice(1)) {
    tab.show();
    tab.hide();
  }
  tabs[0].show();
  await settle();
  // One switch: effects hide the earlier tab before they show the later one.
  for (let shown = 0; shown < tabs.length - 1; shown++) {
    tabs[shown].hide();
    tabs[shown + 1].show();
    await settle();
  }
  expect(gpu.built).toHaveLength(tabs.length);
  expect(gpu.live).toHaveLength(tabs.length);
});

it("evicts the oldest hidden renderer when a new split appears", async () => {
  for (let index = 0; index < LIVE_RENDERER_BUDGET; index++) {
    const tab = open(String(index));
    tab.show();
    if (index > 0) tab.hide();
  }
  await settle();
  open("split").show();
  await settle();
  expect(gpu.live).toHaveLength(LIVE_RENDERER_BUDGET);
  expect(gpu.live).not.toContain("1");
  expect(gpu.live).toContain("0");
  expect(gpu.live).toContain("split");
});
