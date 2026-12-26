import { List, LoaderCircle, Settings2 } from "lucide-react";
import { machineConnectionLabel } from "./machineConnection";
import type { ReactNode } from "react";
import { useMachineSidebar } from "@app/fleet-monitor";
import { useTranslation } from "react-i18next";
import { MachineSidebarList } from "../../components/MachineSidebarList";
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
  session,
  machines,
  loading,
  remoteSource,
  machineControls,
  batchSelection,
  section,
  selectedMachine,
  selectSection,
  selectMachine,
}: {
  session: string;
  machines?: Machine[];
  loading: boolean;
  remoteSource: ReactNode;
  machineControls?: ReactNode;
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

  const currentId = section === "machine" ? selectedMachine : null;
  const { controls, visible, notice } = useMachineSidebar(
    session,
    (machines ?? []).map(({ target, error }) => ({
      ...target,
      name: target.local ? t("applications.local") : target.name,
      description: [target.os, target.arch].filter(Boolean).join(" "),
      status: t(machineConnectionLabel(target)),
      error,
    })),
  );
  return (
    <>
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
        <div className="px-2 pb-1">{controls}</div>
        {notice && (
          <p role="status" className="px-2 py-1 text-xs text-muted">
            {notice}
          </p>
        )}
        <MachineSidebarList
          machines={visible}
          selectedId={currentId}
          onSelect={selectMachine}
          source={remoteSource}
          loaded={!!machines && !loading && !notice}
          renderRow={({ id, name, online, error }, button) => {
            if (!batchSelection?.multiple) return button;
            const current = currentId === id;
            const extra = batchSelection.extraTargets.has(id);
            return (
              <div className="flex min-w-0 items-center gap-1">
                <input
                  type="checkbox"
                  className="ml-2 size-3.5 shrink-0 accent-accent"
                  aria-label={t("applications.selectBatchMachine", { name })}
                  checked={current || Boolean(extra)}
                  disabled={
                    batchSelection.disabled ||
                    current ||
                    (!extra && (!online || Boolean(error)))
                  }
                  onChange={(event) =>
                    batchSelection.toggleTarget(id, event.target.checked)
                  }
                />
                {button}
              </div>
            );
          }}
        />
      </nav>
      {machineControls}
    </>
  );
}
