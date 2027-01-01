import { SegmentedTabs } from "../../components/SegmentedTabs";
import { History, Plus, Settings2 } from "lucide-react";
import { useText } from "./text";
export function ChatHeader({
  title,
  task,
  terminal,
  settings,
  back,
  viewTerminal,
  browse,
  switchThread,
}: {
  title: string;
  task: boolean;
  terminal: boolean;
  settings: () => void;
  back: () => void;
  viewTerminal: (on: boolean) => void;
  browse: (on: boolean) => void;
  switchThread: () => void;
}) {
  const t = useText();
  return (
    <header className="at-bar">
      <button className="app-button-ghost" onClick={back}>
        {t("back")}
      </button>
      <h1 className="at-fill">{title}</h1>
      {!task && (
        <SegmentedTabs
          id="at-chat"
          label={t("mode")}
          tabs={[
            { id: "chat", label: t("chatMode") },
            { id: "terminal", label: t("terminalMode") },
          ]}
          selected={terminal ? "terminal" : "chat"}
          onSelect={(mode) => {
            viewTerminal(mode === "terminal");
          }}
        />
      )}
      {!task && (
        <>
          <button
            className="app-button-ghost"
            title={t("history")}
            onClick={() => browse(true)}
          >
            <History size={16} />
          </button>
          <button
            className="app-button-ghost"
            title={t("newChat")}
            onClick={() => switchThread()}
          >
            <Plus size={16} />
          </button>
          <button
            className="app-button-ghost"
            title={t("settings")}
            onClick={settings}
          >
            <Settings2 size={16} />
          </button>
        </>
      )}
    </header>
  );
}
