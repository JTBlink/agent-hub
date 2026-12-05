import { List, LoaderCircle, Monitor, Server, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Machine } from "./api";

type Section = "overview" | "configuration" | "machine";

export function ApplicationsSidebar({
  machines,
  loading,
  section,
  selectedMachine,
  selectSection,
  selectMachine,
}: {
  machines?: Machine[];
  loading: boolean;
  section: Section;
  selectedMachine: string | null;
  selectSection: (section: Exclude<Section, "machine">) => void;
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
      <h2 className="mb-1 mt-3 px-2 text-xs font-semibold text-secondary">
        {t("applications.targetMachines")}{" "}
        {machines && <span className="ml-1 text-muted">{machines.length}</span>}
        {loading && (
          <LoaderCircle
            size={12}
            className="ml-1 inline-block text-accent-light motion-safe:animate-spin"
            aria-hidden="true"
          />
        )}
      </h2>
      {machines?.map(({ target }) => {
        const Icon = target.local ? Monitor : Server;
        const state = t(
          target.online ? "applications.online" : "applications.offline",
        );
        const name = target.local ? t("applications.local") : target.name;
        return (
          <button
            type="button"
            className="applications-sidebar-item text-xs"
            aria-current={
              section === "machine" && selectedMachine === target.id
                ? "page"
                : undefined
            }
            key={target.id}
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
        );
      })}
    </nav>
  );
}
