import { invoke } from "@tauri-apps/api/core";
import type { GroupSnapshot } from "./herdrProjectGroups";

function checked(snapshot: GroupSnapshot) {
  if (!Array.isArray(snapshot?.groups) || typeof snapshot.revision !== "string")
    throw new Error("Invalid project groups snapshot");
  return snapshot;
}

export const loadProjectGroups = (session: string) =>
  invoke<GroupSnapshot>("load_project_groups", { session }).then(checked);
export const saveProjectGroups = (session: string, change: GroupSnapshot) =>
  invoke<GroupSnapshot>("save_project_groups", { session, change }).then(
    checked,
  );
