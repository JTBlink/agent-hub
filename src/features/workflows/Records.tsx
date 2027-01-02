import { useTranslation } from "react-i18next";
import { Monitor, RefreshCw, History, ChevronRight } from "lucide-react";
import type { Inventory, Run } from "./engine";
export function Records({
  page,
  inventory,
  refresh,
  btn,
  list,
  focus,
}: {
  page: string;
  inventory: Inventory;
  refresh: (m?: string) => void;
  btn: (key: string, icon: React.ReactNode, fn: () => void) => React.ReactNode;
  list: Run[];
  focus: (id: string) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  return page === "machines" ? (
    <>
      <header className="wf-bar">
        <strong className="wf-fill">{t("machines")}</strong>
        {btn("reload", <RefreshCw size={15} />, () => refresh())}
      </header>
      <div className="wf-scroller">
        <div className="wf-journal">
          <p>{t("machineHint")}</p>
          {inventory.machines.map((m) => (
            <section key={m.id} className="wf-event">
              <Monitor size={18} />
              <div className="wf-fill">
                <strong>{m.name}</strong> · {t(m.online ? "online" : "offline")}
                <small>{m.id === "local" ? t("coordinator") : m.id}</small>
                {inventory.targets
                  .filter((b) => b.machine === m.id)
                  .map((b, i) => (
                    <p key={i}>
                      {"member" in b
                        ? b.projectName +
                          " · " +
                          b.tool +
                          " · " +
                          (b.native ? t("native") : t("terminal"))
                        : t("task")}{" "}
                      / {b.name}
                    </p>
                  ))}
              </div>
              {m.online &&
                btn("inspect", <RefreshCw size={14} />, () => refresh(m.id))}
            </section>
          ))}
        </div>
      </div>
    </>
  ) : (
    <>
      <header className="wf-bar">
        <strong>{t(page)}</strong>
        <small>{list.length}</small>
      </header>
      <div className="wf-scroller">
        <div className="wf-journal">
          {!list.length && <p>{t("empty")}</p>}
          {list.map((r) => (
            <button key={r.id} className="wf-event" onClick={() => focus(r.id)}>
              <History size={16} />
              <div className="wf-fill">
                <strong>
                  {r.plan.name} ·{" "}
                  {r.live
                    ? "v" + r.version
                    : t(r.singleStep ? "rehearse" : "simulate")}
                </strong>
                {r.recovery && (
                  <small>{t("attempt", { count: r.recovery.attempt })}</small>
                )}
                <p>
                  {r.plan.steps.find((n) => n.id === r.node)?.name}{" "}
                  {r.binding?.host}
                </p>
                <small>{new Date(r.at).toLocaleString()}</small>
              </div>
              <span className="wf-pill" data-state={r.status}>
                {t(r.status)}
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
