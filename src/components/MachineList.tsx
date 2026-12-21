import { Fragment, type ReactNode } from "react";
import { Monitor, Server } from "lucide-react";
import { cn } from "../utils";

export interface MachineListItem {
  id: string;
  name: string;
  local: boolean;
  online: boolean;
  status: string;
  warning?: boolean;
  description?: string;
  detail?: ReactNode;
}

export function MachineList<T extends MachineListItem>({
  machines,
  selectedId,
  buttonClassName,
  currentPage = false,
  showStatus = true,
  onSelect,
  renderRow,
}: {
  machines: readonly T[];
  selectedId: string | null;
  buttonClassName: string;
  currentPage?: boolean;
  showStatus?: boolean;
  onSelect: (id: string) => void;
  renderRow: (
    machine: T,
    parts: { button: ReactNode; status: ReactNode },
  ) => ReactNode;
}) {
  return machines.map((machine) => {
    const { id, name, description, online, local } = machine;
    const Icon = local ? Monitor : Server;
    const status = (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 whitespace-nowrap",
          machine.warning
            ? "max-w-[55%] text-warning"
            : online
              ? "text-success"
              : "text-muted",
        )}
      >
        <span
          className="size-1.5 shrink-0 rounded-full bg-current"
          aria-hidden="true"
        />
        <span className="truncate" title={machine.status}>
          {machine.status}
        </span>
      </span>
    );
    const button = (
      <button
        type="button"
        className={cn(buttonClassName, machine.detail && "flex-wrap gap-y-0")}
        aria-current={
          selectedId === id ? (currentPage ? "page" : true) : undefined
        }
        onClick={() => onSelect(id)}
      >
        <Icon size={15} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate" title={name}>
            {name}
          </span>
          {description && (
            <small className="block truncate text-muted" title={description}>
              {description}
            </small>
          )}
        </span>
        {showStatus && status}
        {machine.detail && (
          <span className="min-w-0 basis-full pl-6">{machine.detail}</span>
        )}
      </button>
    );
    return (
      <Fragment key={id}>{renderRow(machine, { button, status })}</Fragment>
    );
  });
}
