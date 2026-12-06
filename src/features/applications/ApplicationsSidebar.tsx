import { List, LoaderCircle, Monitor, Server, Settings2 } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Machine } from "./api";

export type ApplicationSection = "overview" | "configuration" | "machine";

type BatchSelection = {
  multiple: boolean;
  extraTargets: ReadonlySet<string>;
  disabled: boolean;
  toggleMultiple: () => void;
  toggleTarget: (id: string, checked: boolean) => void;
};

export function ApplicationsSidebar({
  machines,
  loading,
  remoteSource,
  batchSelection,
  section,
  selectedMachine,
  selectSection,
  selectMachine,
}: {
  machines?: Machine[];
  loading: boolean;
  remoteSource: ReactNode;
  batchSelection?: BatchSelection;
  section: ApplicationSection;
  selectedMachine: string | null;
  selectSection: (section: Exclude<ApplicationSection, "machine">) => void;
  selectMachine: (id: string) => void;
}) {
  const { t } = useTranslation();
  const entries = [
    { id: "overview", text: t("applications.overview"), Icon: List },
    {
      id: "configuration",
      text: t("applications.configuration"),
      Icon: Settings2,
    },
  ] as const;

  function machineRow({ target, error }: Machine) {
    const Icon = target.local ? Monitor : Server;
    const state = t(
      target.online ? "applications.online" : "applications.offline",
    );
    const name = target.local ? t("applications.local") : target.name;
    const current = section === "machine" && selectedMachine === target.id;
    const extra = batchSelection?.extraTargets.has(target.id);
    return (
      <div className="flex min-w-0 items-center gap-1" key={target.id}>
        {batchSelection?.multiple && (
          <input
            type="checkbox"
            className="ml-2 size-3.5 shrink-0 accent-accent"
            aria-label={t("applications.selectBatchMachine", { name })}
            checked={current || Boolean(extra)}
            disabled={
              batchSelection.disabled ||
              current ||
              (!extra && (!target.online || Boolean(error)))
            }
            onChange={(event) =>
              batchSelection.toggleTarget(target.id, event.target.checked)
            }
          />
        )}
        <button
          type="button"
          className="applications-sidebar-item min-w-0 text-xs"
          aria-current={current ? "page" : undefined}
          onClick={() => selectMachine(target.id)}
        >
          <Icon size={15} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate" title={name}>
            {name}
          </span>
          <span
            className={`flex shrink-0 items-center gap-1 ${target.online ? "text-success" : "text-muted"}`}
          >
            <span
              className="size-1.5 rounded-full bg-current"
              aria-hidden="true"
            />
            {state}
          </span>
        </button>
      </div>
    );
  }

  return (
    <nav
      className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2"
      aria-label={t("applications.title")}
    >
      {entries.map(({ id, text, Icon }) => (
        <button
          type="button"
          key={id}
          className="applications-sidebar-item"
          aria-current={section === id ? "page" : undefined}
          onClick={() => selectSection(id)}
        >
          <Icon size={16} aria-hidden="true" />
          <span>{text}</span>
        </button>
      ))}
      <div className="mb-1 mt-3 flex items-center justify-between gap-2 px-2">
        <h2 className="text-xs font-semibold text-secondary">
          {t("applications.targetMachines")}{" "}
          {machines && (
            <span className="ml-1 text-muted">{machines.length}</span>
          )}
          {loading && (
            <LoaderCircle
              size={12}
              className="ml-1 inline-block text-accent-light motion-safe:animate-spin"
              aria-hidden="true"
            />
          )}
        </h2>
        {batchSelection && (
          <button
            type="button"
            className="app-button-ghost px-1.5 py-0.5 aria-pressed:bg-surface-active aria-pressed:text-accent-light"
            aria-pressed={batchSelection.multiple}
            disabled={batchSelection.disabled}
            onClick={batchSelection.toggleMultiple}
          >
            {t("applications.multiSelectTargets")}
          </button>
        )}
      </div>
      {machines?.filter(({ target }) => target.local).map(machineRow)}
      {remoteSource}
      {machines?.filter(({ target }) => !target.local).map(machineRow)}
    </nav>
  );
}
