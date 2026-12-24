import type { Terminal } from "@xterm/xterm";
import { beforeEach, expect, it, vi } from "vitest";
import {
  createTerminalRenderer,
  WARM_RENDERER_LIMIT,
} from "../terminalRenderer";

const gpu = vi.hoisted(() => ({
  live: [] as string[],
  built: [] as string[],
  next: "",
  lose: new Map<string, () => void>(),
}));
vi.mock("@xterm/addon-webgl", () => ({
  WebglAddon: class {
    name = gpu.next;
    constructor() {
      gpu.built.push(this.name);
      gpu.live.push(this.name);
    }
    onContextLoss(callback: () => void) {
      gpu.lose.set(this.name, callback);
    }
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
    redraw() {
      gpu.next = name;
      renderer.redraw();
    },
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
  gpu.lose.clear();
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

it("releases the tab hidden longest ago beyond the warm limit", async () => {
  const names = Array.from({ length: WARM_RENDERER_LIMIT + 1 }, (_, index) =>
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
  expect(gpu.live).toHaveLength(WARM_RENDERER_LIMIT);
  expect(gpu.live).not.toContain("1");
  expect(gpu.live).toContain("0");
  tabs[1].show();
  expect(gpu.built.filter((name) => name === "1")).toHaveLength(2);
});

it("keeps the tab being shown when the one before it hides first", async () => {
  const tabs = Array.from({ length: WARM_RENDERER_LIMIT + 1 }, (_, index) =>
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

it("drops hidden renderers before rebuilding for new fonts", () => {
  const a = open("a");
  const b = open("b");
  a.show();
  a.hide();
  b.show();
  // Every pane hears the font event; the hidden one must not keep the atlas.
  b.redraw();
  expect(gpu.live).toEqual(["b"]);
  a.redraw();
  expect(gpu.live).toEqual(["b"]);
  expect(gpu.built).toEqual(["a", "b", "b"]);
  a.show();
  expect(gpu.built).toEqual(["a", "b", "b", "a"]);
});

it("forgets a hidden renderer whose context was lost or whose pane closed", async () => {
  const a = open("a");
  const b = open("b");
  a.show();
  a.hide();
  b.show();
  b.hide();
  gpu.lose.get("a")?.();
  expect(gpu.live).toEqual(["b"]);
  b.dispose();
  expect(gpu.live).toEqual([]);
  // Neither entry still counts towards the warm limit.
  const more = Array.from({ length: WARM_RENDERER_LIMIT }, (_, index) =>
    open(`more-${index}`),
  );
  for (const tab of more) {
    tab.show();
    tab.hide();
  }
  await settle();
  expect(gpu.live).toHaveLength(WARM_RENDERER_LIMIT);
  a.show();
  expect(gpu.built.filter((name) => name === "a")).toHaveLength(2);
});
