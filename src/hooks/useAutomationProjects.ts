import { useEffect, useState } from "react";
import { automationProjectKey } from "../lib/automation";
import { getProjectMetadata, type Project } from "../lib/tauri";
import { useActiveWorkspace } from "./useActiveWorkspace";

export function useAutomationProjects(
  visibleProjects: readonly Project[],
  generation: number,
) {
  const { project: activeProject } = useActiveWorkspace(visibleProjects);
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => {
    let active = true;
    void getProjectMetadata().then(
      (value) => {
        if (active) setProjects(value);
      },
      () => {
        /* Directory names remain available when the project list cannot be read. */
      },
    );
    return () => {
      active = false;
    };
  }, [generation]);
  const defaultProject = activeProject
    ? automationProjectKey(activeProject.path)
    : "all";
  const [filter, setFilter] = useState({
    defaultProject,
    project: defaultProject,
  });
  const setProject = (project: string) =>
    setFilter({ defaultProject, project });
  const project =
    filter.defaultProject === defaultProject ? filter.project : defaultProject;
  if (filter.defaultProject !== defaultProject) setProject(defaultProject);
  return { projects, activeProject, project, setProject };
}
