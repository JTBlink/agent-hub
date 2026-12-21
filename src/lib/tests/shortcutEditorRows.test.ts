import { expect, it } from "vitest";
import { shortcutEditorRows } from "../shortcutEditorRows";
import {
  groupShortcuts,
  shortcutScopeKey,
  type ToolbarEntry,
} from "../terminalToolbar";

const global: ToolbarEntry = {
  id: "check",
  action: "command",
  label: "Check",
  visible: true,
  icon: "terminal",
  command: "echo global",
};
const root = { ...global, command: "echo root" };
const lint = { ...root, id: "lint", project_id: "app" };
const snapshot = {
  revision: "linked",
  parent_changes: [root, lint],
  changes: [],
  entries: [],
  unmatched_override_ids: [],
};

it("distinguishes a global definition from the project version inherited by a checkout", () => {
  const user = shortcutEditorRows([global], undefined, snapshot);
  expect(user.rows).toEqual([global]);
  expect(user.scopeDetail(global).key).toBe("terminalToolbar.overriddenAtRoot");
  const linked = shortcutEditorRows([], [global], snapshot);
  expect(linked.rows).toEqual([root, lint]);
  expect(linked.scopeDetail(root).key).toBe("terminalToolbar.fromProjectRoot");
  expect(shortcutEditorRows([root], [global]).scopeDetail(root).key).toBe(
    "terminalToolbar.projectOverride",
  );
});

it("keeps full checkout entries in local order and previews inheritance on removal", () => {
  const copy = { ...lint, command: "echo local" };
  const other = { ...copy, id: "other" };
  const local = { ...root, label: "Local check" };
  const entries = [
    { ...local, overridden: true },
    { ...other, overridden: false },
    { ...copy, overridden: false },
  ];
  const current = { ...snapshot, changes: [local, other, copy], entries };
  const editor = shortcutEditorRows(current.changes, [global], current);
  expect(editor.rows).toEqual([local, other, copy]);
  const ids = new Set(entries.map((entry) => entry.id));
  const bar = groupShortcuts(entries, ids, new Set([global.id]), ids);
  expect(bar.shortcuts.map(shortcutScopeKey)).toEqual(
    editor.rows.map((row) => editor.scopeDetail(row).key),
  );
  expect(editor.scopeDetail(copy).key).toBe("terminalToolbar.worktreeOnly");
  const restored = shortcutEditorRows([local, other], [global], current);
  expect(restored.rows).toEqual([local, lint, other]);
  expect(restored.fromParent(lint)).toBe(true);
});
