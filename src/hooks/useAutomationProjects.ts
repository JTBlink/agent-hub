import { useEffect, useState } from "react";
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
  const [project, setProject] = useState("all");
  return { projects, activeProject, project, setProject };
}
