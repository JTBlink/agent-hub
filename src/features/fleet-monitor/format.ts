import type { FleetMachine } from "./api";

export function machineName(machine: FleetMachine, localLabel: string) {
  return machine.local ? localLabel : machine.name;
}

export function machineHostname(machine: FleetMachine, displayName: string) {
  const hostname = machine.hostname?.trim();
  return hostname && hostname !== displayName ? hostname : null;
}

/** Observed interfaces are display metadata, never SSH destinations. */
export function machineIps(machine: FleetMachine) {
  if (machine.local || !machine.ip_addresses?.length) return null;
  const current =
    machine.connection === "online" && machine.sampling === "fresh";
  return {
    addresses: machine.ip_addresses,
    current,
    label: current ? "fleetMonitor.ipAddress" : "fleetMonitor.lastIp",
  };
}

export function machineSearchText(machine: FleetMachine, localLabel: string) {
  const name = machineName(machine, localLabel);
  return [
    name,
    machine.os,
    machine.arch,
    machineHostname(machine, name),
    ...(machineIps(machine)?.addresses ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function formatPercent(locale: string) {
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  return (value: number | null | undefined) =>
    value == null || !Number.isFinite(value)
      ? "—"
      : percent.format(value / 100);
}

export function processMemory(bytes: number | null, locale: string) {
  if (bytes === null) return "—";
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const gibibytes = bytes / 1024 ** 3;
  return gibibytes >= 1
    ? `${format.format(gibibytes)} GiB`
    : `${format.format(bytes / 1024 ** 2)} MiB`;
}
