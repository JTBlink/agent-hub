import { metricKeys } from "./timeline";

export const sortModes = ["attention", ...metricKeys] as const;
export const statuses = ["all", "online", "attention", "offline"] as const;

export function fleetView(value: string | null) {
  return statuses.find((status) => status === value) ?? "all";
}
