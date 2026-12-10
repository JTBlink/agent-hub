import type { ProjectShortcuts, ToolbarEntry } from "./terminalToolbar";

const editableFields = [
  "action",
  "label",
  "icon",
  "visible",
  "agent",
  "target",
  "scheme_id",
  "command",
  "prompt",
  "new_tab",
  "dedicated_tab",
  "fresh_context",
] as const satisfies readonly (keyof ToolbarEntry)[];

type RebasedDraft = { entries: ToolbarEntry[] } | { unavailableId: string };

/** Replay only this editor's changes over the latest effective project settings. */
export function rebaseProjectShortcutDraft(
  original: ProjectShortcuts,
  draft: ToolbarEntry[],
  latest: ProjectShortcuts,
): RebasedDraft {
  const originalEntries = new Map(
    original.entries.map((entry) => [entry.id, entry]),
  );
  const latestEntries = new Map(
    latest.entries.map((entry) => [entry.id, entry]),
  );
  const changed = new Map(latest.changes.map((entry) => [entry.id, entry]));
  const draftIds = new Set(draft.map(({ id }) => id));
  const originalIds = new Set(original.changes.map(({ id }) => id));
  for (const id of originalIds) {
    if (!draftIds.has(id)) changed.delete(id);
  }

  for (const entry of draft) {
    const before = originalEntries.get(entry.id);
    const current = latestEntries.get(entry.id);
    if (!before) {
      if (current) return { unavailableId: entry.id };
      changed.set(entry.id, entry);
      continue;
    }
    const editedFields = editableFields.filter(
      (field) => entry[field] !== before[field],
    );
    if (!editedFields.length) continue;
    if (
      !current ||
      (current.action !== before.action && current.action !== entry.action)
    )
      return { unavailableId: entry.id };
    const merged = { ...current };
    for (const field of editedFields) {
      Object.assign(merged, { [field]: entry[field] });
    }
    changed.set(entry.id, merged);
  }

  const originalOrder = [
    ...[...originalIds].filter((id) => draftIds.has(id)),
    ...[...draftIds].filter((id) => !originalIds.has(id)),
  ];
  // Respect an intentional reorder while keeping entries added externally.
  if (draft.some(({ id }, index) => id !== originalOrder[index])) {
    return {
      entries: [
        ...draft.flatMap(({ id }) => {
          const entry = changed.get(id);
          return entry ? [entry] : [];
        }),
        ...[...changed.values()].filter(({ id }) => !draftIds.has(id)),
      ],
    };
  }
  return { entries: [...changed.values()] };
}
