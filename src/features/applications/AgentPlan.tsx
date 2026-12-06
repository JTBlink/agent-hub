import { ClipboardList, Package, Search, Terminal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentIcon } from "../../components/AgentIcon";
import type { Application, Change, Machine, Mode } from "./api";
import { agentOperation } from "./agentPlanModel";

const MAX_OPERATIONS = 128;

function toggle(set: Set<string>, id: string, selected: boolean) {
  const next = new Set(set);
  if (selected) next.add(id);
  else next.delete(id);
  return next;
}

export function AgentPlan({
  apps,
  machines,
  agent,
  busy,
  run,
}: {
  apps: Application[];
  machines: Machine[];
  agent: string | null;
  busy: boolean;
  run: (changes: Change[], mode: Mode) => void;
}) {
  const { t } = useTranslation();
  const [selectedApps, setSelectedApps] = useState(() => new Set<string>());
  const [query, setQuery] = useState("");

  const plan = machines.flatMap((machine) =>
    apps
      .filter((app) => selectedApps.has(app.id))
      .flatMap((app) => agentOperation(machine, app) ?? []),
  );
  const visible = apps.filter((app) => {
    const category = t(`applications.categories.${app.category}`, {
      defaultValue: app.category,
    });
    return `${app.name} ${category}`
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  });
  const appCount = apps.filter(({ id }) => selectedApps.has(id)).length;
  const installCount = plan.filter(
    ({ change }) => change.action === "install",
  ).length;
  const targetName = (machine: Machine) =>
    machine.target.local ? t("applications.local") : machine.target.name;
  const emptyPlan = !appCount
    ? "applications.emptyAgentPlan"
    : "applications.noPlanOperations";
  const rowClass =
    "flex min-w-0 items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-hover focus-within:ring-1 focus-within:ring-accent";
  const inputClass = "size-3.5 shrink-0 accent-accent";

  return (
    <section className="space-y-3">
      <header className="app-toolbar">
        <h2 className="text-sm font-semibold">
          {t("applications.agentBatch")}
        </h2>
        {machines.length > 1 && (
          <span className="text-xs text-muted">
            {t("applications.selectedMachines", { count: machines.length })}
          </span>
        )}
      </header>
      <div className="agent-plan-columns grid items-start gap-3">
        <fieldset className="app-panel min-w-0 divide-y divide-border-subtle">
          <legend className="sr-only">{t("applications.catalog")}</legend>
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Package size={15} className="text-muted" aria-hidden="true" />
              {t("applications.catalog")}
            </span>
            <span className="text-xs tabular-nums text-muted">
              {t("applications.selectedApps", { count: appCount })}
            </span>
          </div>
          <div className="space-y-2 p-2.5">
            <label className="app-input flex w-full items-center gap-2 focus-within:border-border">
              <Search
                size={14}
                className="shrink-0 text-muted"
                aria-hidden="true"
              />
              <input
                className="min-w-0 flex-1 bg-transparent outline-none"
                aria-label={t("applications.searchApps")}
                placeholder={t("applications.searchApps")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="agent-plan-apps grid max-h-72 gap-1 overflow-y-auto p-0.5">
              {visible.map((app) => {
                const checked = selectedApps.has(app.id);
                const disabled =
                  busy ||
                  (!checked &&
                    !machines.some((machine) => agentOperation(machine, app)));
                return (
                  <label
                    key={app.id}
                    className={`${rowClass} ${checked ? "bg-surface-active" : ""} ${disabled ? "text-muted" : "cursor-pointer"}`}
                  >
                    <input
                      type="checkbox"
                      className={inputClass}
                      checked={checked}
                      disabled={disabled}
                      onChange={(event) =>
                        setSelectedApps((current) =>
                          toggle(current, app.id, event.target.checked),
                        )
                      }
                    />
                    <AgentIcon
                      agentKey={app.id}
                      className="size-6"
                      fallback={<Package size={13} className="text-muted" />}
                    />
                    <span className="min-w-0 truncate" title={app.name}>
                      {app.name}
                    </span>
                  </label>
                );
              })}
            </div>
            {!visible.length && (
              <p className="px-2 pb-1 text-xs text-muted">
                {t("applications.noApps")}
              </p>
            )}
          </div>
        </fieldset>

        <section className="app-panel-muted divide-y divide-border-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <ClipboardList
                size={15}
                className="text-muted"
                aria-hidden="true"
              />
              {t("applications.agentPlanPreview")}
            </h3>
            <span className="text-xs tabular-nums text-muted" role="status">
              {t("applications.agentPlanCounts", {
                installs: installCount,
                upgrades: plan.length - installCount,
              })}
            </span>
          </div>
          {plan.length ? (
            <ul
              className="max-h-48 divide-y divide-border-subtle overflow-y-auto"
              aria-label={t("applications.agentPlan")}
            >
              {plan.map(
                ({ app, machine, current, version, source, change }) => (
                  <li
                    key={`${machine.target.id}/${app.id}`}
                    className="space-y-1 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <strong>{app.name}</strong>
                      <span className="break-all text-muted">
                        {targetName(machine)}
                      </span>
                      <span className="ml-auto rounded bg-surface-active px-1.5 text-secondary">
                        {t(`applications.${change.action}`)}
                      </span>
                    </div>
                    {version && (
                      <code>
                        {current ? `${current} → ` : ""}
                        {version}
                      </code>
                    )}
                    {source && (
                      <p className="break-all text-muted">
                        {t("applications.downloadUrl")} <code>{source}</code>
                      </p>
                    )}
                  </li>
                ),
              )}
            </ul>
          ) : (
            <p
              className="px-3 py-3 text-xs leading-relaxed text-muted"
              role="status"
            >
              {t(emptyPlan)}
            </p>
          )}
        </section>
      </div>
      <div className="app-toolbar border-t border-border-subtle pt-3">
        <span className="text-xs tabular-nums text-muted">
          {plan.length > MAX_OPERATIONS ? (
            <span className="text-danger" role="status">
              {t("applications.agentPlanLimit", { count: MAX_OPERATIONS })}
            </span>
          ) : (
            t("applications.agentPlanTotal", { count: plan.length })
          )}
        </span>
        <button
          type="button"
          className="app-button-primary"
          disabled={
            busy || !agent || !plan.length || plan.length > MAX_OPERATIONS
          }
          title={
            agent
              ? t("applications.defaultAgent", { agent })
              : t("applications.agentUnavailable")
          }
          onClick={() =>
            run(
              plan.map(({ change }) => change),
              "agent",
            )
          }
        >
          <Terminal size={14} aria-hidden="true" />
          {t("applications.startAgentPlan")}
        </button>
      </div>
    </section>
  );
}
