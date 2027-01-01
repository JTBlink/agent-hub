import { useSyncExternalStore } from "react";
import { productConfig } from "@app/product";
import { useWorkbench } from "./workbench";

export type SidebarChoice = "default" | "show" | "hide";
type Overrides = Map<string, Exclude<SidebarChoice, "default">>;

interface SidebarPreferences {
  overrides: Overrides;
  primaryOrder: string[];
}

const primaryOrderKey = "$primaryOrder";

const storageKey = `agent-hub:${productConfig.id}:sidebar-overrides`;
const listeners = new Set<() => void>();

export function canConfigureSidebarEntry(id: string) {
  return id !== primaryOrderKey && id !== "settings";
}

function readRaw() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function decode(raw: string | null): SidebarPreferences {
  const preferences: SidebarPreferences = {
    overrides: new Map(),
    primaryOrder: [],
  };
  if (!raw) return preferences;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || Array.isArray(data) || typeof data !== "object")
      return preferences;
    for (const [id, value] of Object.entries(data)) {
      if (id === primaryOrderKey && Array.isArray(value)) {
        preferences.primaryOrder = value.filter(
          (entry): entry is string => typeof entry === "string",
        );
      } else if (
        canConfigureSidebarEntry(id) &&
        (value === "show" || value === "hide")
      ) {
        preferences.overrides.set(id, value);
      }
    }
  } catch {
    // Invalid preferences fall back to the product layout.
  }
  return preferences;
}

/** Keep the product's slots for entries absent from the saved order. */
function applyPrimaryOrder(defaults: readonly string[], saved: string[]) {
  const remaining = new Set(defaults);
  const ordered = saved.filter((id) => remaining.delete(id));
  let position = 0;
  return defaults.map((id) => (remaining.has(id) ? id : ordered[position++]));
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

function save({ overrides, primaryOrder }: SidebarPreferences) {
  if (overrides.size || primaryOrder.length) {
    const data: Record<string, unknown> = Object.fromEntries(overrides);
    if (primaryOrder.length) data[primaryOrderKey] = primaryOrder;
    localStorage.setItem(storageKey, JSON.stringify(data));
  } else {
    localStorage.removeItem(storageKey);
  }
  listeners.forEach((listener) => listener());
}

export function setSidebarChoice(id: string, choice: SidebarChoice) {
  if (!canConfigureSidebarEntry(id)) return;
  const preferences = decode(localStorage.getItem(storageKey));
  if (choice === "default") preferences.overrides.delete(id);
  else preferences.overrides.set(id, choice);
  save(preferences);
}

export function moveSidebarEntry(
  defaults: readonly string[],
  from: string,
  to: string,
) {
  if (from === to) return;
  const preferences = decode(localStorage.getItem(storageKey));
  const order = applyPrimaryOrder(defaults, preferences.primaryOrder);
  const source = order.indexOf(from);
  const target = order.indexOf(to);
  if (source < 0 || target < 0) return;
  order.splice(source, 1);
  order.splice(target, 0, from);
  preferences.primaryOrder = order.some((id, index) => id !== defaults[index])
    ? order
    : [];
  save(preferences);
}

export function resetSidebarChoices() {
  save({ overrides: new Map(), primaryOrder: [] });
}

export function useSidebarPreferences() {
  const { sidebar } = useWorkbench();
  const { overrides, primaryOrder } = decode(
    useSyncExternalStore(subscribe, readRaw),
  );
  const orderedPrimary = applyPrimaryOrder(sidebar.primary, primaryOrder);
  const reordered = new Set(
    orderedPrimary.filter((id, index) => id !== sidebar.primary[index]),
  );
  const workspaceVisible =
    sidebar.primary.includes("herdr") && overrides.get("herdr") !== "hide";
  const visible = (id: string) => {
    const choice = overrides.get(id);
    if (choice) return choice === "show";
    return id !== "agent-team" || !workspaceVisible;
  };
  return {
    sidebar,
    overrides,
    orderedPrimary,
    reordered,
    hasPreferences: overrides.size > 0 || primaryOrder.length > 0,
    visiblePrimary: orderedPrimary.filter(visible),
    visibleBottom: sidebar.bottom.filter(visible),
  };
}
