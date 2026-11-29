import type { LocalPort } from "./portsApi";

export type PortSort = "endpoint" | "cpu" | "memory";

interface PortProcess {
  owner: LocalPort;
  endpoints: LocalPort[];
}

interface PortGroup {
  id: string;
  name: string;
  path?: string | null;
  processes: PortProcess[];
  endpointCount: number;
  firstPort: number;
  cpu: number | null;
  memory: number | null;
}

export function groupLocalPorts(
  ports: LocalPort[],
  sort: PortSort,
): PortGroup[] {
  const groups = new Map<string, PortGroup>();
  const owners = new Map<string, PortProcess>();
  const ordered = [...ports].sort((a, b) => a.port - b.port);
  for (const row of ordered) {
    const id = row.application_path
      ? `app:${row.application_path}`
      : `pid:${row.pid}`;
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        path: row.application_path,
        name: row.application || row.process,
        firstPort: row.port,
        endpointCount: 0,
        cpu: null,
        memory: null,
        processes: [],
      };
      groups.set(id, group);
    }
    const ownerId = JSON.stringify([id, row.pid, row.started]);
    let process = owners.get(ownerId);
    if (!process) {
      process = { owner: row, endpoints: [] };
      owners.set(ownerId, process);
      group.processes.push(process);
      if (row.cpu_percent != null)
        group.cpu = (group.cpu ?? 0) + row.cpu_percent;
      if (row.memory_bytes != null)
        group.memory = (group.memory ?? 0) + row.memory_bytes;
    }
    process.endpoints.push(row);
    group.endpointCount++;
  }
  return [...groups.values()].sort((a, b) => {
    if (sort !== "endpoint") {
      const byMetric = (b[sort] ?? -1) - (a[sort] ?? -1);
      if (byMetric) return byMetric;
    }
    return a.firstPort - b.firstPort || a.name.localeCompare(b.name);
  });
}
