import type { HerdrPane, HerdrWorkspace } from "./herdrControlApi";
import type { Project } from "../../../lib/tauri";
import {
  groupHerdrWorkspaces,
  herdrDirectoryKey,
  isHerdrAppSpace,
} from "./herdrWorkspaces";

export interface ProjectBinding {
  project_id?: string | null;
  path?: string | null;
  workspace_id?: string | null;
}
export interface GroupMember {
  id: string;
  name: string;
  primary: boolean;
  description: string;
  binding?: ProjectBinding;
}
export interface ProjectGroup {
  id: string;
  name: string;
  description: string;
  members: GroupMember[];
  folded?: boolean;
}
export type GroupSnapshot = {
  groups: ProjectGroup[];
  revision: string;
  legacy: boolean;
  cli?: string;
};
export type RegisteredProject = Pick<
  Project,
  "id" | "path" | "name" | "workspace_type"
>;
export type ProjectChoice = {
  key: string;
  name: string;
  binding: ProjectBinding;
  spaces: HerdrWorkspace[];
};

function projectPath(space: HerdrWorkspace) {
  const tree = space.worktree;
  const repo = herdrDirectoryKey(tree?.repo_key);
  if (tree?.is_linked_worktree && repo?.endsWith("/.git"))
    return repo.slice(0, -5);
  return tree?.checkout_path || space.directory;
}

/** A single choice covers all spaces and linked worktrees of the project. */
export function projectCatalog(
  registered: RegisteredProject[],
  spaces: HerdrWorkspace[],
) {
  const options = new Map<string, ProjectChoice>();
  const paths = new Map<string, ProjectChoice>();
  const rows = new Map<string, ProjectChoice>();
  const { roots, children } = groupHerdrWorkspaces(spaces);
  for (const item of registered) {
    if (item.workspace_type !== "project") continue;
    const entry = {
      key: "project:" + item.id,
      name: item.name,
      binding: { project_id: item.id, path: item.path },
      spaces: [],
    };
    options.set(entry.key, entry);
    paths.set(herdrDirectoryKey(item.path) ?? item.path, entry);
  }
  for (const space of roots) {
    if (!isHerdrAppSpace(space.workspace_id)) continue;
    const path = projectPath(space);
    const key = herdrDirectoryKey(path);
    let entry = key ? paths.get(key) : undefined;
    if (!entry) {
      entry = {
        key: key ? "path:" + key : space.workspace_id,
        name: space.label,
        binding: path ? { path } : { workspace_id: space.workspace_id },
        spaces: [],
      };
      options.set(entry.key, entry);
      if (key) paths.set(key, entry);
    }
    for (const row of [space, ...(children.get(space.workspace_id) ?? [])]) {
      entry.spaces.push(row);
      rows.set(row.workspace_id, entry);
    }
  }
  function resolve(m: GroupMember) {
    const b = m.binding;
    return (
      (b?.project_id ? options.get("project:" + b.project_id) : undefined) ??
      (b?.path ? paths.get(herdrDirectoryKey(b.path) ?? b.path) : undefined) ??
      (b?.workspace_id ? rows.get(b.workspace_id) : undefined)
    );
  }
  return {
    options: [...options.values()],
    rows,
    resolve,
    roots: roots.filter((s) => isHerdrAppSpace(s.workspace_id)),
  };
}
export type Catalog = ReturnType<typeof projectCatalog>;
export function memberFor(choice: ProjectChoice): GroupMember {
  return {
    id: crypto.randomUUID(),
    name: choice.name,
    primary: false,
    description: "",
    binding: choice.binding,
  };
}

/** Upgrade old workspace IDs as soon as their project identity is known.
 * Keep unresolved members until the original space reappears. */
export function reconcileGroups(groups: ProjectGroup[], catalog: Catalog) {
  let changed = false;
  const seen = new Set<string>();
  const next = groups.map((g) => ({
    ...g,
    members: g.members.flatMap((m) => {
      const choice = catalog.resolve(m);
      if (!choice) return [m];
      if (
        seen.has(choice.key) &&
        m.binding?.workspace_id &&
        !m.description &&
        !m.primary
      ) {
        changed = true;
        return [];
      }
      seen.add(choice.key);
      const b = choice.binding;
      if (
        (b.workspace_id && m.name) ||
        (m.binding?.project_id && !b.project_id)
      )
        return [m];
      if (
        (m.binding?.project_id ?? null) === (b.project_id ?? null) &&
        (m.binding?.path ?? null) === (b.path ?? null) &&
        !m.binding?.workspace_id &&
        m.name
      )
        return [m];
      changed = true;
      return [{ ...m, name: m.name || choice.name, binding: b }];
    }),
  }));
  return changed ? next : groups;
}

export function moveMember(
  groups: ProjectGroup[],
  catalog: Catalog,
  choice: ProjectChoice,
  target?: string,
) {
  const source = groups
    .flatMap((g) => g.members)
    .find((m) => catalog.resolve(m) === choice);
  return groups.map((g) => {
    const members = g.members.filter((m) => m !== source);
    if (g.id === target)
      members.push(source ? { ...source, primary: false } : memberFor(choice));
    return { ...g, members };
  });
}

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

/** A cross-directory merge leaves both projects intact. When the survivor
 * has no owner, inherit the first source group without losing the source link. */
export function mergedProjectGroups(
  groups: ProjectGroup[],
  catalog: Catalog,
  batches: string[][],
) {
  let next = groups;
  for (const [target, ...rest] of batches) {
    const choice = catalog.rows.get(target);
    const owner = (item: ProjectChoice | undefined) =>
      item &&
      next.find((g) => g.members.some((m) => catalog.resolve(m) === item));
    if (!choice || owner(choice)) continue;
    const parent = rest.map((id) => owner(catalog.rows.get(id))).find(Boolean);
    if (parent) next = moveMember(next, catalog, choice, parent.id);
  }
  return next;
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
