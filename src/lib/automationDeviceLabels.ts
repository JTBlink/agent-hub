import type { AutomationExecutionDevice } from "./tauri";

import { displayHostname } from "./machineHostname";

export function remoteDeviceLabels(
  devices: readonly AutomationExecutionDevice[],
) {
  const names = new Map(
    devices.map(({ id, name }) => [id, displayHostname(name)]),
  );
  const counts = new Map<string, number>();
  for (const name of names.values())
    counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const [id, name] of names) {
    if (!name) names.set(id, id.slice(0, 6));
    else if (counts.get(name)! > 1)
      names.set(id, `${name} · ${id.slice(0, 6)}`);
  }
  return names;
}
