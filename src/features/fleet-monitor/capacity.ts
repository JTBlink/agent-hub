import { diskCapacity } from "../../lib/systemLoad";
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
