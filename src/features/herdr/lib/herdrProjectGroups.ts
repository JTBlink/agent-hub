import type { HerdrPane, HerdrWorkspace } from "./herdrControlApi";
import { herdrDirectoryKey, isHerdrAppSpace } from "./herdrWorkspaces";

export type ProjectGroup = { name: string; ids: string[]; folded: boolean };

/** The first ID survives. Keep the active terminal's space whenever possible. */
export function sameNameSpaces(spaces: HerdrWorkspace[], active?: string) {
  const byName = new Map<string, string[]>();
  for (const { workspace_id: id, label } of spaces) {
    const name = label.trim();
    if (!isHerdrAppSpace(id) || !name) continue;
    const ids = byName.get(name) ?? [];
    if (id === active) ids.unshift(id);
    else ids.push(id);
    byName.set(name, ids);
  }
  return [...byName.values()].filter((ids) => ids.length > 1);
}

/** Keep the survivor's group, or inherit the first grouped member's. */
export function mergedProjectGroups(
  groups: ProjectGroup[],
  batches: string[][],
) {
  const owners = new Map(
    groups.flatMap((group) => group.ids.map((id) => [id, group] as const)),
  );
  const removed = new Set<string>();
  const additions = new Map<ProjectGroup, string[]>();
  for (const [target, ...sources] of batches) {
    for (const id of sources) removed.add(id);
    if (owners.has(target)) continue;
    const owner = sources.map((id) => owners.get(id)).find(Boolean);
    if (owner) additions.set(owner, [...(additions.get(owner) ?? []), target]);
  }
  return groups.map((group) => ({
    ...group,
    ids: [
      ...group.ids.filter((id) => !removed.has(id)),
      ...(additions.get(group) ?? []),
    ],
  }));
}

/** The central tab strip is scoped to one checkout. Expose each other
 * checkout in a shared space through its own live pane. */
export function workspaceDirectories(panes: HerdrPane[]) {
  const bySpace = new Map<string, Map<string, HerdrPane>>();
  for (const pane of panes) {
    if (!isHerdrAppSpace(pane.workspace_id) || !pane.cwd) continue;
    const paths =
      bySpace.get(pane.workspace_id) ?? new Map<string, HerdrPane>();
    const path = herdrDirectoryKey(pane.cwd) ?? pane.cwd;
    if (!paths.has(path)) paths.set(path, pane);
    bySpace.set(pane.workspace_id, paths);
  }
  return bySpace;
}
