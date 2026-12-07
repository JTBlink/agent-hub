import type { Machine } from "./api";

/** Older inventory fixtures and caches may only expose the execution guard. */
export function machineConnectionLabel(target: Machine["target"]) {
  if (target.connection === "unknown") return "applications.connectionUnknown";
  return target.online ? "applications.online" : "applications.offline";
}
