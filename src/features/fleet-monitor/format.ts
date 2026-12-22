import type { FleetMachine } from "./api";

export function machineName(machine: FleetMachine, localLabel: string) {
  return machine.local ? localLabel : machine.name;
}

export function remoteHostname(machine: FleetMachine) {
  return machine.local ? null : machine.hostname?.trim() || null;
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
