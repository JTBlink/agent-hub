import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import { getProjectMetadata, getProjects, type Project } from "../lib/tauri";

export function useProjectRefresh(
  removedProjectIds: Set<string>,
  setProjects: Dispatch<SetStateAction<Project[]>>,
) {
  const mounted = useRef(true);
  const running = useRef<Promise<Project[]> | null>(null);
  const queued = useRef<Promise<Project[]> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(
    async (metadataOnly: boolean) => {
      try {
        const projects = metadataOnly
          ? await getProjectMetadata()
          : await getProjects();
        const registered = projects.filter(
          (project) => !removedProjectIds.has(project.id),
        );
        if (mounted.current) setProjects(registered);
        return registered;
      } catch (error) {
        console.error("Failed to load projects:", error);
        return [];
      }
    },
    [removedProjectIds, setProjects],
  );

  return useCallback(
    async (opened?: Project, metadataOnly = false): Promise<Project[]> => {
      if (opened) {
        if (removedProjectIds.has(opened.id)) return [];
        setProjects((current) =>
          current.some((project) => project.id === opened.id)
            ? current.map((project) =>
                project.id === opened.id
                  ? { ...project, visited_at: opened.visited_at }
                  : project,
              )
            : [...current, opened],
        );
        return [opened];
      }
      if (metadataOnly) return load(true);

      const startScan = () => {
        running.current = load(false).finally(() => {
          running.current = null;
        });
        return running.current;
      };
      if (queued.current) return queued.current;
      if (!running.current) return startScan();

      // A mutation may finish after the active scan took its snapshot.
      // Give all waiting callers a single scan starting after that mutation.
      queued.current = running.current.then(() => {
        queued.current = null;
        return mounted.current ? startScan() : [];
      });
      return queued.current;
    },
    [load, removedProjectIds, setProjects],
  );
}
