import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, type RouteObject } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";

const pagePath = workbenchModules["fleet-monitor"].path;
const FleetMonitorPage = lazy(async () => ({
  default: (await import("./FleetMonitorPage")).FleetMonitorPage,
}));

export const fleetMonitorRoutes: RouteObject[] = [
  {
    path: pagePath,
    element: (
      <Suspense fallback={null}>
        <FleetMonitorPage />
      </Suspense>
    ),
  },
  {
    path: `${pagePath}/alerts`,
    element: (
      <Suspense fallback={null}>
        <FleetMonitorPage alertsOnly />
      </Suspense>
    ),
  },
];

export function fleetMonitorMachineUrl(
  id: string,
  source: string,
): string | undefined {
  return `${pagePath}?${new URLSearchParams({ machine: id, source })}`;
}

function activityUrl(search: string): string {
  const input = new URLSearchParams(search);
  const remembered = new URLSearchParams();
  const source = input.get("source");
  const machine = input.get("machine");
  const view = input.get("view");
  const query = input.get("q");
  const sort = input.get("sort");
  const validSource =
    source === "default" ||
    !!source?.match(/^hc:[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/);
  if (source && validSource) remembered.set("source", source);
  if (
    machine === "" ||
    machine === "local" ||
    ((!source || validSource) &&
      machine &&
      /^remote:[^\p{Cc}]{1,256}$/u.test(machine))
  )
    remembered.set("machine", machine);
  if (view && ["online", "offline", "attention"].includes(view))
    remembered.set("view", view);
  if (query) remembered.set("q", query.slice(0, 250));
  if (
    sort &&
    ["attention", "cpu_percent", "memory_percent", "disk_percent"].includes(
      sort,
    )
  )
    remembered.set("sort", sort);
  return remembered.size ? `${pagePath}?${remembered}` : pagePath;
}

/** The icon restores this window's last monitor view; explicit peer links keep their own targets. */
export function useFleetMonitorActivityUrl(): string {
  const { pathname, search } = useLocation();
  const [last, setLast] = useState(pagePath);
  const current = pathname === pagePath ? activityUrl(search) : undefined;
  if (current && current !== last) setLast(current);
  return current ?? last;
}

export function useFleetMonitorActiveCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let closed = false;
    let received = false;
    let unlisten: (() => void) | undefined;
    void listen<number>("fleet-monitor-active", ({ payload }) => {
      received = true;
      if (!closed) setCount(payload);
    })
      .then((dispose) => {
        if (closed) dispose();
        else unlisten = dispose;
      })
      .catch(() => {})
      .then(() =>
        closed ? undefined : invoke<number>("fleet_monitor_active_count"),
      )
      .then((active) => {
        if (!closed && !received && active !== undefined) setCount(active);
      })
      .catch(() => {});
    return () => {
      closed = true;
      unlisten?.();
    };
  }, []);
  return count;
}

export { useMachineSidebar } from "./useMachineSidebar";

export { AutomationMachines as automationMachines } from "./AutomationMachines";
