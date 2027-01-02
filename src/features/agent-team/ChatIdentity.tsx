import type { ChatLabel } from "./chatMachines";

export function ChatIdentity({ name, label, details }: ChatLabel) {
  return (
    <span
      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 leading-4"
      title={label ? name + "\n" + details : name}
    >
      <span className="truncate">{name}</span>
      {label && <span className="truncate text-xs text-muted">{label}</span>}
    </span>
  );
}
