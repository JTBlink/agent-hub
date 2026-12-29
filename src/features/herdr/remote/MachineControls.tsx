import {
  ChevronDown,
  List,
  Monitor,
  Plus,
  Server,
  Settings,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { CardActionMenu } from "../../../components/CardActionMenu";
import type { Machine, MachineRef } from "./api";

import { machineStatus } from "./machineStatus";

export function MachineControls({
  compact = false,
  localHostname,
  machines,
  selected,
  overview,
  onSelect,
  onAdd,
  onManage,
}: {
  compact?: boolean;
  localHostname?: string;
  machines: Machine[];
  selected?: MachineRef;
  overview?: { active: boolean; label: string; onSelect: () => void };
  onSelect: (machine?: Machine) => void;
  onAdd: () => void;
  onManage: () => void;
}) {
  const { t } = useTranslation();
  const hostname = localHostname?.trim().replace(/\.local\.?$/i, "");
  const localLabel = hostname
    ? `${t("herdr.remote.local")} · ${hostname}`
    : t("herdr.remote.local");
  const isSelected = (machine: Machine) =>
    machine.id === selected?.id &&
    machine.session === selected.session &&
    machine.name === selected.name;
  const current = machines.find(isSelected);
  const label = overview?.active
    ? overview.label
    : selected
      ? (current?.name ?? selected.name)
      : localLabel;
  const Icon = overview?.active ? List : selected ? Server : Monitor;
  const status = selected ? t(machineStatus(current?.state)) : undefined;
  return (
    <div
      className={
        compact
          ? "order-last min-w-0 max-w-56"
          : "shrink-0 border-t border-border-subtle px-2 py-1"
      }
    >
      <CardActionMenu
        label={t("herdr.remote.switchMachine", { machine: label })}
        align="start"
        className="w-full"
        triggerClassName={
          compact
            ? "flex h-[calc(26px/var(--app-scale))] w-full min-w-0 items-center gap-1.5 px-1 text-xs"
            : "flex w-full items-center gap-2 px-2 py-1.5 text-xs"
        }
        triggerIcon={
          <>
            <Icon size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left" title={label}>
              {label}
            </span>
            {status && !compact && (
              <span className="shrink-0 text-muted">{status}</span>
            )}
            <ChevronDown size={12} className="shrink-0 text-muted" />
          </>
        }
        actions={[
          ...(overview
            ? [
                {
                  key: "overview",
                  label: overview.label,
                  icon: <List size={14} />,
                  checked: overview.active,
                  onSelect: overview.onSelect,
                },
              ]
            : []),
          {
            key: "local",
            label: localLabel,
            icon: <Monitor size={14} />,
            checked: !selected && !overview?.active,
            onSelect: () => onSelect(),
          },
          ...machines.map((machine) => ({
            key: machine.name,
            label:
              machine.state === "connected"
                ? machine.name
                : `${machine.name} · ${t(machineStatus(machine.state))}`,
            icon: <Server size={14} />,
            checked: isSelected(machine),
            onSelect: () => onSelect(machine),
          })),
          {
            key: "add",
            label: t("herdr.remote.add"),
            icon: <Plus size={14} />,
            separatorBefore: true,
            onSelect: onAdd,
          },
          {
            key: "manage",
            label: t("herdr.remote.manage"),
            icon: <Settings size={14} />,
            onSelect: onManage,
          },
        ]}
      />
    </div>
  );
}
