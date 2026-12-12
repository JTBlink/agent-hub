import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { herdrDirectoryKey } from "../../../integrations/herdr/contracts";

interface ProjectSession {
  name: string;
  label: string;
  directories: string[];
}

function directorySessions(sessions: ProjectSession[]) {
  const labels = new Map<string, number>();
  for (const { label } of sessions)
    labels.set(label, (labels.get(label) ?? 0) + 1);
  const directories = new Map<string, string[]>();
  for (const { name, label, directories: paths } of sessions) {
    const display = labels.get(label) === 1 ? label : `${label} (${name})`;
    for (const path of new Set(paths.map(herdrDirectoryKey))) {
      if (path === undefined) continue;
      const matches = directories.get(path) ?? [];
      matches.push(display);
      directories.set(path, matches);
    }
  }
  return directories;
}

/** Read on menu open, independently of the side panel's selected session. */
export function useHerdrProjectSessions() {
  const [sessions, setSessions] =
    useState<ReadonlyMap<string, readonly string[]>>();
  const revision = useRef(0);
  useEffect(
    () => () => {
      ++revision.current;
    },
    [],
  );

  const refresh = () => {
    const request = ++revision.current;
    setSessions(undefined);
    void invoke<ProjectSession[]>("herdr_project_sessions")
      .then((values) => {
        if (revision.current === request)
          setSessions(directorySessions(values));
      })
      .catch(() => {
        // Missing evidence must not create a misleading session label.
      });
  };
  return { sessions, refresh };
}
