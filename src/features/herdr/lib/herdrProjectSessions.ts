import {
  herdrDirectoryKey,
  type HerdrProjectMembership,
} from "../../../integrations/herdr/contracts";

/** One row of `herdr_project_sessions`. */
export interface HerdrProjectSession {
  name: string;
  label: string;
  directories: string[];
}

/** The nearest registered project at or above the directory owns it. */
function owningProject(directory: string, projects: readonly string[]) {
  let owner: string | undefined;
  for (const project of projects)
    if (
      (directory === project || directory.startsWith(`${project}/`)) &&
      project.length > (owner?.length ?? -1)
    )
      owner = project;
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
  const repeatedLabels = new Map<string, number>();
  for (const { label } of sessions)
    repeatedLabels.set(label, (repeatedLabels.get(label) ?? 0) + 1);
  const owned = sessions.map(({ name, label, directories }) => ({
    name,
    display: repeatedLabels.get(label) === 1 ? label : `${label} (${name})`,
    projects: new Set(
      directories.flatMap((directory) => {
        const key = herdrDirectoryKey(directory);
        return (key ? owningProject(key, projects) : undefined) ?? [];
      }),
    ),
  }));
  const selected = owned.find((session) => session.name === current);
  return {
    labels: (path) => {
      const key = herdrDirectoryKey(path);
      return owned
        .filter((session) => key && session.projects.has(key))
        .map((session) => session.display);
    },
    inCurrent: (path) => {
      const key = herdrDirectoryKey(path);
      return selected && !!key && selected.projects.has(key);
    },
  };
}
