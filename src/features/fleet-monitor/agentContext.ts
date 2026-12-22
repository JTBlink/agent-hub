import type { TFunction } from "i18next";
import { resolveMachineConnection } from "@app/herdr";
import {
  agentPageRequest,
  type AgentContextSection,
  type AgentSidebarRequest,
} from "../../lib/agentSidebarContext";
import { diskCapacity } from "../../lib/systemLoad";
import type { FleetMachine } from "./api";
import { validVolume, volumePercent } from "./capacity";
import {
  machineName,
  formatPercent,
  processMemory,
  machineIps,
} from "./format";
import type { ProcessRow } from "./processRows";

interface ContextTarget {
  source: string;
  machine: FleetMachine;
  connection: string;
  sampling: string;
  reasons?: readonly string[];
}
interface ProcessContext {
  rows: readonly ProcessRow[];
  at?: number;
  error?: string;
}

function usage(t: TFunction, machine: FleetMachine, locale: string) {
  const percent = formatPercent(locale);
  const sample = machine.sample;
  const parts = [
    `CPU ${percent(sample?.cpu_percent)}`,
    `${t("fleetMonitor.memory")} ${percent(sample?.memory_percent)}`,
  ];
  const available = diskCapacity(sample?.memory_available_bytes);
  if (available) parts.push(t("fleetMonitor.availableCapacity", { available }));
  return parts.join(" · ");
}

function diskSummary(t: TFunction, machine: FleetMachine, locale: string) {
  const percent = formatPercent(locale);
  const volumes = machine.volumes?.filter(validVolume);
  if (!volumes?.length) return percent(machine.sample?.disk_percent);
  return volumes
    .map((volume) => {
      const available = diskCapacity(volume.available_bytes);
      const total = diskCapacity(volume.total_bytes);
      return `${volume.mount} ${percent(volumePercent(volume))} · ${t("fleetMonitor.availableCapacity", { available })} / ${total}`;
    })
    .join(" | ");
}

function ipField(t: TFunction, machine: FleetMachine) {
  const ips = machineIps(machine);
  return ips && { label: t(ips.label), value: ips.addresses.join(", ") };
}

export function fleetSummary(
  t: TFunction,
  locale: string,
  machines: readonly FleetMachine[],
  status: Record<FleetMachine["connection"], string>,
) {
  return machines.slice(0, 50).map((machine) => {
    const ip = ipField(t, machine);
    return {
      id: machine.id,
      text: [
        machineName(machine, t("fleetMonitor.local")),
        machine.id,
        status[machine.connection],
        machine.sampling,
        ...(ip ? [ip.label + " " + ip.value] : []),
        usage(t, machine, locale),
        diskSummary(t, machine, locale),
      ].join(" · "),
    };
  });
}

export function machineRequest(
  t: TFunction,
  locale: string,
  target: ContextTarget,
  processes?: ProcessContext,
): AgentSidebarRequest {
  const { machine, source, connection, sampling, reasons } = target;
  const name = machineName(machine, t("fleetMonitor.local"));
  const ip = ipField(t, machine);
  const id = `fleet:${source}:${machine.id}`;
  const request = agentPageRequest({
    id,
    title: t("fleetMonitor.title") + " · " + name,
    fields: [
      { label: t("agentSidebar.item"), value: name },
      { label: t("fleetMonitor.remoteSource"), value: source },
      { label: t("fleetMonitor.machineId"), value: machine.id },
      { label: t("fleetMonitor.hostName"), value: machine.hostname },
      ...(ip ? [ip] : []),
      {
        label: t("fleetMonitor.status"),
        value: [connection, sampling].join(" · "),
      },
      {
        label: t("agentSidebar.system"),
        value: [machine.os, machine.arch].filter(Boolean).join(" · "),
      },
      {
        label: t("fleetMonitor.lastSample"),
        value:
          machine.sample && new Date(machine.sample.at).toLocaleString(locale),
      },
      { label: t("fleetMonitor.metrics"), value: usage(t, machine, locale) },
      { label: t("fleetMonitor.disk"), value: diskSummary(t, machine, locale) },
      { label: t("fleetMonitor.attention"), value: reasons?.join(" / ") },
    ],
  });
  const sections = [...(request.sections ?? [])];
  if (processes) sections.push(processSection(t, locale, id, processes));
  if (machine.local) return { ...request, sections };
  return {
    ...request,
    sections,
    loadContext: async () => {
      const info = await resolveMachineConnection(source, machine.id);
      const ssh = info?.ssh;
      const more = agentPageRequest({
        id: id + "/ssh",
        title: "SSH",
        fields: [
          {
            label: t("fleetMonitor.sshCommand"),
            value: ssh?.command ?? t("fleetMonitor.connectionMissing"),
          },
          { label: t("fleetMonitor.hostName"), value: ssh?.host },
          { label: t("herdr.remote.sshUser"), value: ssh?.user },
          { label: t("herdr.remote.port"), value: ssh?.port },
          { label: t("herdr.remote.coreSession"), value: info?.session },
        ],
      });
      return { sections: [...sections, ...(more.sections ?? [])] };
    },
  };
}

function processSection(
  t: TFunction,
  locale: string,
  id: string,
  { rows, at, error }: ProcessContext,
): AgentContextSection {
  const percent = formatPercent(locale);
  return {
    id: id + "/processes",
    title: t("fleetMonitor.processes"),
    fields: [
      {
        label: t("fleetMonitor.lastSample"),
        value: at ? new Date(at).toLocaleString(locale) : "—",
      },
      {
        label: t("fleetMonitor.processScope"),
        value: t("fleetMonitor.contextRows", {
          count: Math.min(rows.length, 10),
        }),
      },
      ...(error
        ? [
            {
              label: t("fleetMonitor.status"),
              value: t("fleetMonitor.processError"),
            },
          ]
        : []),
    ],
    items: rows.slice(0, 10).map((row) => ({
      id: row.pid === null ? "name:" + row.name : "pid:" + row.pid,
      text: [
        row.name,
        row.pid === null
          ? t("fleetMonitor.processCount", { count: row.count })
          : "PID " + row.pid,
        "CPU " + percent(row.cpu_percent),
        t("fleetMonitor.memory") +
          " " +
          processMemory(row.memory_bytes, locale),
      ].join(" · "),
    })),
  };
}
