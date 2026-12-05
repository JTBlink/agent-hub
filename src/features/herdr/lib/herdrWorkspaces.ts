import type { HerdrWorkspace } from "./herdrControlApi";

export function isHerdrAppSpace(id: string) {
  return id.startsWith("hc:space/");
}

export function herdrWorkspaceVisibility(
  spaces: HerdrWorkspace[],
  hideStandalone: boolean,
) {
  const shared = spaces.filter((space) => isHerdrAppSpace(space.workspace_id));
  return {
    rows: hideStandalone ? shared : spaces,
    standaloneCount: spaces.length - shared.length,
  };
}

export function countHerdrWorkspaces(spaces: HerdrWorkspace[]) {
  return (
    spaces.filter((space) => isHerdrAppSpace(space.workspace_id)).length ||
    spaces.length
  );
}

/** Keep repository worktrees together within their shared or standalone source. */
export function groupHerdrWorkspaces(spaces: HerdrWorkspace[]) {
  const repositoryKey = (space: HerdrWorkspace) =>
    `${isHerdrAppSpace(space.workspace_id) ? "shared" : "standalone"}:${space.worktree?.repo_key}`;
  const parents = new Map<string, string>();
  for (const space of spaces) {
    const worktree = space.worktree;
    if (
      worktree?.repo_key &&
      !worktree.is_linked_worktree &&
      !parents.has(repositoryKey(space))
    )
      parents.set(repositoryKey(space), space.workspace_id);
  }
  const children = new Map<string, HerdrWorkspace[]>();
  const roots = spaces.filter((space) => {
    const worktree = space.worktree;
    const parent =
      worktree?.is_linked_worktree && parents.get(repositoryKey(space));
    if (!parent) return true;
    const list = children.get(parent) ?? [];
    list.push(space);
    children.set(parent, list);
    return false;
  });
  return { roots, children };
}

export function herdrDirectoryKey(path?: string | null): string | undefined {
  return path?.replace(/\\/g, "/").replace(/\/+$/, "");
}

export function reconcileHerdrWorkspaceOrder(
  spaces: HerdrWorkspace[],
  savedOrder: string[],
) {
  const rootIds = groupHerdrWorkspaces(spaces).roots.map(
    (space) => space.workspace_id,
  );
  const appSpaces = rootIds.filter(isHerdrAppSpace);
  const local = rootIds.filter((id) => !isHerdrAppSpace(id));
  const available = new Set(local);
  return [
    ...appSpaces,
    ...savedOrder.filter(
      (id, index) => available.has(id) && savedOrder.indexOf(id) === index,
    ),
    ...local.filter((id) => !savedOrder.includes(id)),
  ];
}

export function orderHerdrWorkspaces(
  spaces: HerdrWorkspace[],
  savedOrder: string[],
) {
  const { roots, children } = groupHerdrWorkspaces(spaces);
  const order = reconcileHerdrWorkspaceOrder(spaces, savedOrder);
  const byId = new Map(roots.map((space) => [space.workspace_id, space]));
  return order.flatMap((id) => {
    const root = byId.get(id);
    return root ? [root, ...(children.get(id) ?? [])] : [];
  });
}

export function moveHerdrWorkspaceRoot(
  spaces: HerdrWorkspace[],
  savedOrder: string[],
  activeId: string,
  overId: string,
) {
  const order = reconcileHerdrWorkspaceOrder(spaces, savedOrder);
  const from = order.indexOf(activeId);
  const to = order.indexOf(overId);
  if (
    from < 0 ||
    to < 0 ||
    from === to ||
    isHerdrAppSpace(activeId) ||
    isHerdrAppSpace(overId)
  )
    return order;
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
