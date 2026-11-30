import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Terminal, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getErrorMessage } from "../../lib/error";
import {
  createAutomationTerminal,
  pendingAutomationTerminals,
  type AutomationTerminalLaunch,
  type TerminalEvent,
  type TerminalSize,
} from "../../lib/terminalApi";
import {
  listenWorkspaceEvent,
  workspaceWindowLabel,
} from "../../lib/workspaceWindow";
import { ThemedSelect } from "../ThemedSelect";
import { TerminalPane } from "./TerminalPane";

function AutomationTerminal({
  id,
  visible,
  onExit,
}: {
  id: string;
  visible: boolean;
  onExit: (id: string) => void;
}) {
  const createSession = useCallback(
    (size: TerminalSize, onEvent: (event: TerminalEvent) => void) =>
      createAutomationTerminal(id, size, onEvent).catch((error) => {
        onExit(id);
        throw error;
      }),
    [id, onExit],
  );
  return (
    <div className="h-full min-h-0" hidden={!visible}>
      <TerminalPane
        projectId="automation"
        createSession={createSession}
        visible={visible}
        active={visible}
        onExit={() => onExit(id)}
        onReady={() => {}}
      />
    </div>
  );
}

/** Render scheduled PTYs independently of navigation and keep hidden panes running. */
export function AutomationTerminalDock() {
  const { t } = useTranslation();
  const [launches, setLaunches] = useState<AutomationTerminalLaunch[]>([]);
  const [finished, setFinished] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string>();
  const markFinished = useCallback((id: string) => {
    setFinished((current) =>
      current.includes(id) ? current : [...current, id],
    );
  }, []);
  useEffect(() => {
    if (!isTauri() || workspaceWindowLabel() !== "main") return;
    let disposed = false;
    const report = (error: unknown) => {
      if (!disposed) toast.error(getErrorMessage(error, t("common.error")));
    };
    const drain = async () => {
      const pending = await pendingAutomationTerminals();
      if (disposed) return;
      setLaunches((current) => [
        ...current,
        ...pending.filter(
          ({ id }) => !current.some((launch) => launch.id === id),
        ),
      ]);
    };
    const subscription = listenWorkspaceEvent(
      "automation-terminal-pending",
      () => {
        void drain().catch(report);
      },
    );
    void subscription.then(drain, report).catch(report);
    return () => {
      disposed = true;
      void subscription.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [t]);

  if (!launches.length) return null;
  const active = launches.find(({ id }) => id === selected) ?? launches[0];
  const label = t("automation.embeddedTerminals");
  return (
    <section
      aria-label={label}
      className="fixed bottom-12 right-4 z-40 max-w-[calc(100vw-2rem)]"
    >
      <button
        type="button"
        className="app-button-secondary ml-auto flex items-center gap-2 shadow"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Terminal size={16} aria-hidden="true" />
        {label}
      </button>
      <div
        className="mt-2 w-[min(48rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-border bg-surface shadow-xl"
        hidden={!open}
      >
        <div className="flex items-center gap-2 border-b border-border p-2">
          <ThemedSelect
            aria-label={label}
            className="app-input min-w-0 flex-1"
            value={active.id}
            onChange={(event) => setSelected(event.target.value)}
          >
            {launches.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </ThemedSelect>
          {finished.includes(active.id) && (
            <button
              type="button"
              className="app-button-ghost"
              aria-label={t("common.close")}
              onClick={() => {
                setLaunches((current) =>
                  current.filter(({ id }) => id !== active.id),
                );
                setFinished((current) =>
                  current.filter((id) => id !== active.id),
                );
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div
        className={
          open
            ? "h-[min(24rem,50vh)] overflow-hidden rounded-b-lg border border-t-0 border-border bg-surface"
            : "hidden"
        }
      >
        {launches.map(({ id }) => (
          <AutomationTerminal
            key={id}
            id={id}
            visible={open && id === active.id}
            onExit={markFinished}
          />
        ))}
      </div>
    </section>
  );
}
