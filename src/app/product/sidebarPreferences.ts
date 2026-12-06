import { useSyncExternalStore } from "react";
import { productConfig } from "@app/product";
import { useWorkbench } from "./workbench";

export type SidebarChoice = "default" | "show" | "hide";
type Overrides = ReadonlyMap<string, Exclude<SidebarChoice, "default">>;

const storageKey = `agent-hub:${productConfig.id}:sidebar-overrides`;
const listeners = new Set<() => void>();
const fixedEntries = new Set(["projects", "dashboard", "backup", "settings"]);

export function canConfigureSidebarEntry(id: string) {
  return !fixedEntries.has(id);
}

function readRaw() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function decode(raw: string | null): Overrides {
  const overrides: Map<string, "show" | "hide"> = new Map();
  if (!raw) return overrides;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || Array.isArray(data) || typeof data !== "object")
      return overrides;
    for (const [id, choice] of Object.entries(data)) {
      if (
        canConfigureSidebarEntry(id) &&
        (choice === "show" || choice === "hide")
      )
        overrides.set(id, choice);
    }
  } catch {
    // Invalid preferences fall back to the product layout.
  }
  return overrides;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function save(overrides: Overrides) {
  if (overrides.size) {
    localStorage.setItem(
      storageKey,
      JSON.stringify(Object.fromEntries(overrides)),
    );
  } else {
    localStorage.removeItem(storageKey);
  }
  listeners.forEach((listener) => listener());
}

export function setSidebarChoice(id: string, choice: SidebarChoice) {
  if (!canConfigureSidebarEntry(id)) return;
  const next = new Map(decode(localStorage.getItem(storageKey)));
  if (choice === "default") next.delete(id);
  else next.set(id, choice);
  save(next);
}

export function resetSidebarChoices() {
  save(new Map());
}

export function useSidebarPreferences() {
  const { sidebar } = useWorkbench();
  const overrides = decode(useSyncExternalStore(subscribe, readRaw));
  const visible = (id: string) => overrides.get(id) !== "hide";
  return {
    sidebar,
    overrides,
    visiblePrimary: sidebar.primary.filter(visible),
    visibleBottom: sidebar.bottom.filter(visible),
  };
}
