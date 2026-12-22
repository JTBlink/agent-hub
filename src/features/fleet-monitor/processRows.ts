import type { FleetProcess } from "./api";

export type ProcessSort = "cpu_percent" | "memory_bytes";
export type ProcessRow = Omit<FleetProcess, "pid"> & {
  pid: number | null;
  count: number;
};

function total(left: number | null, right: number | null) {
  return left == null || right == null ? null : left + right;
}

/** Only combine the current sample. If a member lacks a reading, the total is unknown. */
export function processRows(
  processes: readonly FleetProcess[],
  {
    query,
    group,
    selected,
    sort,
    ascending,
  }: {
    query: string;
    group: boolean;
    selected: string | null;
    sort: ProcessSort;
    ascending: boolean;
  },
) {
  const text = query.trim().toLowerCase();
  const merge = group && selected === null && !/^\d+$/.test(text);
  const byName = new Map<string, ProcessRow>();
  const rows: ProcessRow[] = [];
  for (const process of processes) {
    if (selected !== null && process.name !== selected) continue;
    if (
      text &&
      !process.name.toLowerCase().includes(text) &&
      !String(process.pid).includes(text)
    )
      continue;
    if (merge) {
      const entry = byName.get(process.name);
      if (entry) {
        entry.count++;
        entry.pid = null;
        entry.cpu_percent = total(entry.cpu_percent, process.cpu_percent);
        entry.memory_bytes = total(entry.memory_bytes, process.memory_bytes);
      } else {
        const row = { ...process, count: 1 };
        byName.set(process.name, row);
        rows.push(row);
      }
    } else rows.push({ ...process, count: 1 });
  }
  rows.sort((a, b) => {
    const x = a[sort],
      y = b[sort];
    if (x === null || y === null)
      return Number(x === null) - Number(y === null);
    return (
      (ascending ? x - y : y - x) ||
      a.name.localeCompare(b.name) ||
      (a.pid ?? 0) - (b.pid ?? 0)
    );
  });
  return rows;
}
