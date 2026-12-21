import {
  shortcutScopeKey,
  type ProjectShortcuts,
  type ToolbarEntry,
} from "./terminalToolbar";

/** Render inherited rows separately so an untouched parent entry never enters the local draft. */
export function shortcutEditorRows(
  draft: ToolbarEntry[],
  inherited: ToolbarEntry[] | undefined,
  snapshot?: ProjectShortcuts,
) {
  const projectMode = inherited !== undefined;
  const parentChanges = snapshot?.parent_changes;
  const parent = new Map(parentChanges?.map((entry) => [entry.id, entry]));
  const local = new Map(
    (projectMode ? draft : snapshot?.changes)?.map((entry) => [
      entry.id,
      entry,
    ]),
  );
  // A complete definition checked out in both directories keeps its local order
  // until it is removed. Then the underlying project entry becomes visible.
  const definitions = new Set(
    snapshot?.entries
      .filter(
        (entry) =>
          entry.overridden === false && !entry.inherited && local.has(entry.id),
      )
      .map((entry) => entry.id),
  );
  const rows =
    projectMode && parentChanges
      ? [
          ...parentChanges
            .filter((entry) => !definitions.has(entry.id))
            .map((entry) => local.get(entry.id) ?? entry),
          ...draft.filter(
            (entry) => !parent.has(entry.id) || definitions.has(entry.id),
          ),
        ]
      : draft;
  const fromParent = ({ id }: ToolbarEntry) => parent.has(id) && !local.has(id);
  const isOverride = ({ id }: ToolbarEntry) =>
    (parent.has(id) && !definitions.has(id)) ||
    !!inherited?.some((entry) => entry.id === id);

  function scopeDetail(entry: ToolbarEntry) {
    if (!projectMode) {
      const overridden = local.has(entry.id) || fromParent(entry);
      const key = fromParent(entry)
        ? "terminalToolbar.overriddenAtRoot"
        : overridden
          ? "terminalToolbar.overriddenHere"
          : undefined;
      return { overridden, key };
    }
    const inheritedRow = fromParent(entry);
    const overridden = inheritedRow
      ? inherited?.some((item) => item.id === entry.id)
      : isOverride(entry);
    return {
      overridden,
      key: shortcutScopeKey({
        inherited: inheritedRow,
        overridden,
        worktreeLocal: !!parentChanges,
      }),
    };
  }
  return { parent, rows, fromParent, isOverride, scopeDetail };
}
