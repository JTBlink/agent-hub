import { diskCapacity } from "../../lib/systemLoad";
import type { FleetMachine, FleetVolume } from "./api";
import type { FleetSample } from "./timeline";

export function availableCapacity(sample: FleetSample | null) {
  const total = sample?.disk_total_bytes;
  const used = sample?.disk_used_bytes;
  return {
    cpu_percent: null,
    memory_percent: diskCapacity(sample?.memory_available_bytes),
    disk_percent:
      total != null && total > 0 && used != null && used >= 0 && used <= total
        ? diskCapacity(total - used)
        : null,
  };
}

export function validVolume(volume: FleetVolume) {
  return (
    !!volume.mount &&
    Number.isFinite(volume.total_bytes) &&
    volume.total_bytes > 0 &&
    Number.isFinite(volume.available_bytes) &&
    volume.available_bytes >= 0 &&
    volume.available_bytes <= volume.total_bytes
  );
}
export function volumePercent(volume: FleetVolume) {
  return (
    ((volume.total_bytes - volume.available_bytes) * 100) / volume.total_bytes
  );
}
export function diskUsage(machine: Pick<FleetMachine, "sample" | "volumes">) {
  const volumes = machine.volumes?.filter(validVolume);
  return volumes?.length
    ? Math.max(...volumes.map(volumePercent))
    : machine.sample?.disk_percent;
}
