// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  moveSidebarEntry,
  resetSidebarChoices,
  setSidebarChoice,
  useSidebarPreferences,
} from "./sidebarPreferences";

const defaults = ["herdr", "projects", "search", "git"];
vi.mock("@app/product", () => ({
  productConfig: {
    id: "sidebar-test",
    sidebar: {
      primary: ["herdr", "projects", "search", "git"],
      bottom: ["settings"],
      defaultPanel: "herdr",
    },
  },
}));

const storageKey = "agent-hub:sidebar-test:sidebar-overrides";
function ActivityBar() {
  const { visiblePrimary, visibleBottom } = useSidebarPreferences();
  return <output>{[...visiblePrimary, ...visibleBottom].join(",")}</output>;
}

it("persists reordered entries alongside legacy visibility preferences and resets both", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem(storageKey, JSON.stringify({ search: "hide" }));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ActivityBar />));
    expect(host.textContent).toBe("herdr,projects,git,settings");
    await act(async () => moveSidebarEntry(defaults, "projects", "herdr"));
    expect(host.textContent).toBe("projects,herdr,git,settings");
    await act(async () => setSidebarChoice("search", "default"));
    expect(host.textContent).toBe("projects,herdr,search,git,settings");
    const saved = localStorage.getItem(storageKey)!;
    localStorage.clear();
    localStorage.setItem(storageKey, saved);
    await act(async () => root.render(<ActivityBar key="reopened" />));
    expect(host.textContent).toBe("projects,herdr,search,git,settings");
    await act(async () => resetSidebarChoices());
    expect(host.textContent).toBe("herdr,projects,search,git,settings");
    expect(localStorage.getItem(storageKey)).toBeNull();
  } finally {
    await act(async () => root.unmount());
    localStorage.removeItem(storageKey);
    vi.unstubAllGlobals();
  }
});

it("keeps new layout slots and discards stale, duplicate, and invalid order entries", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem(
    storageKey,
    JSON.stringify({
      $primaryOrder: ["git", "removed", "git", "herdr", 2],
    }),
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ActivityBar />));
    expect(host.textContent).toBe("git,projects,search,herdr,settings");
    await act(async () => moveSidebarEntry(defaults, "git", "settings"));
    expect(host.textContent).toBe("git,projects,search,herdr,settings");
  } finally {
    await act(async () => root.unmount());
    localStorage.removeItem(storageKey);
    vi.unstubAllGlobals();
  }
});

it("allows hiding workspace and utility entries while keeping the settings recovery entry", () => {
  try {
    setSidebarChoice("projects", "hide");
    setSidebarChoice("dashboard", "hide");
    setSidebarChoice("backup", "hide");
    setSidebarChoice("settings", "hide");
    expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual({
      projects: "hide",
      dashboard: "hide",
      backup: "hide",
    });
  } finally {
    localStorage.removeItem(storageKey);
  }
});
