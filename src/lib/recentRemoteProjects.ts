import { useEffect, useState } from "react";
import { productConfig } from "@app/product";
import { RECENT_PROJECT_LIMIT } from "./recentProjects";

const key = `agent-hub:${productConfig.id}:recent-remote-projects`;
export interface RecentRemoteProject {
  url: string;
  name: string;
  path: string;
}

export function readRemoteProjects(): RecentRemoteProject[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(
        (row) =>
          typeof row?.name === "string" &&
          typeof row.path === "string" &&
          typeof row.url === "string" &&
          /^\/herdr\/remote\/[^/?#]+\/[^/?#]+\?machine=[^&]+&.*space=/.test(
            row.url,
          ),
      )
      .slice(0, RECENT_PROJECT_LIMIT);
  } catch {
    return [];
  }
}

export function rememberRemoteProject(project: RecentRemoteProject) {
  const rows = readRemoteProjects();
  if (
    rows[0]?.url === project.url &&
    rows[0].path === project.path &&
    rows[0].name === project.name
  )
    return;
  try {
    localStorage.setItem(
      key,
      JSON.stringify(
        [project, ...rows.filter((row) => row.url !== project.url)].slice(
          0,
          RECENT_PROJECT_LIMIT,
        ),
      ),
    );
    window.dispatchEvent(new Event(key));
  } catch {
    // A full history store should not prevent opening a remote terminal.
  }
}

export function useRecentRemoteProjects() {
  const [rows, setRows] = useState(readRemoteProjects);
  useEffect(() => {
    const update = () => setRows(readRemoteProjects());
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) update();
    };
    window.addEventListener(key, update);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(key, update);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return rows;
}
