import type { RemoteRegistry } from "../components/RemoteCliPicker";
export function remoteCliSelection(
  inventory: RemoteRegistry,
  pin?: string | null,
) {
  return inventory.providers.find(
    (p) =>
      !p.reason &&
      (pin ? p.binding === pin : !inventory.invalid && p.automatic),
  );
}
