import type { RouteObject } from "react-router-dom";

export const fleetMonitorRoutes: RouteObject[] = [];
export function fleetMonitorMachineUrl(
  _id: string,
  _source: string,
): string | undefined {
  void _id;
  void _source;
  return undefined;
}

export function useFleetMonitorActiveCount(): number {
  return 0;
}

export function useFleetMonitorActivityUrl(): undefined {
  return undefined;
}
