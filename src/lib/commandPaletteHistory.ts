import { productConfig } from "@app/product";

const storageKey = `agent-hub:${productConfig.id}:command-palette-history`;
const limit = 24;

export function readCommandHistory(): string[] {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(storageKey) ?? "[]",
    );
    return Array.isArray(stored)
      ? [
          ...new Set(
            stored.filter((item): item is string => typeof item === "string"),
          ),
        ].slice(0, limit)
      : [];
  } catch {
    return [];
  }
}

export function rememberCommand(id: string, current: string[]) {
  const history = [
    id,
    ...new Set(
      [...readCommandHistory(), ...current].filter((item) => item !== id),
    ),
  ].slice(0, limit);
  try {
    localStorage.setItem(storageKey, JSON.stringify(history));
  } catch {
    // History remains available in memory when storage is unavailable.
  }
  return history;
}
