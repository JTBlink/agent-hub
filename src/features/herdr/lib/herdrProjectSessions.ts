import {
  herdrDirectoryKey,
  type HerdrProjectMembership,
} from "../../../integrations/herdr/contracts";

/** One row of `herdr_project_sessions`: where the side panel's workspaces are open. */
export interface HerdrProjectSession {
  name: string;
  label: string;
  opened: string[];
  /** Main checkouts of opened linked worktrees; their project is in the session. */
  main_checkouts: string[];
}

/** The nearest of `roots` at or above the directory owns it. */
function nearestOwner(directory: string, roots: Iterable<string>) {
  let owner: string | undefined;
  for (const root of roots)
    if (
      (directory === root || directory.startsWith(`${root}/`)) &&
      root.length > (owner?.length ?? -1)
    )
      owner = root;
  return owner;
}

export function herdrProjectMembership(
  sessions: readonly HerdrProjectSession[],
  projectPaths: readonly string[],
  current: string | undefined,
): HerdrProjectMembership {
  const projects = projectPaths.flatMap(
    (path) => herdrDirectoryKey(path) ?? [],
  );
  const owned = sessions.map(({ name, opened, main_checkouts }) => ({
    name,
    opened,
    projects: new Set(
      [...opened, ...main_checkouts].flatMap((directory) => {
        const key = herdrDirectoryKey(directory);
        return (key ? nearestOwner(key, projects) : undefined) ?? [];
      }),
    ),
  }));
  const selected = owned.find((session) => session.name === current);
  return {
    inCurrent: (path) => {
      const key = herdrDirectoryKey(path);
      return selected && !!key && selected.projects.has(key);
    },
    openCheckouts: (checkouts) => {
      if (!selected) return undefined;
      const paths = new Map(
        checkouts.flatMap((path) => {
          const key = herdrDirectoryKey(path);
          return key ? [[key, path]] : [];
        }),
      );
      return new Set(
        selected.opened.flatMap((directory) => {
          const key = herdrDirectoryKey(directory);
          const owner = key && nearestOwner(key, paths.keys());
          return (owner && paths.get(owner)) || [];
        }),
      );
    },
  };
}
