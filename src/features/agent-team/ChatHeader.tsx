import { provider } from "./providers";
import type { Profile, ProjectRef } from "./model";
import type { ReactNode } from "react";
import { ConversationModes } from "../../components/ConversationModes";
import { History, ArrowLeft, Settings, Info, UsersRound } from "lucide-react";
import { useText } from "./text";
export function ChatHeader({
  title,
  switchable,
  group,
  count,
  task,
  terminal,
  settings,
  back,
  viewTerminal,
  browse,
  details,
  toggleDetails,
  tabs,
}: {
  title: string;
  switchable: boolean;
  group: boolean;
  count?: number;
  task: boolean;
  terminal: boolean;
  settings: () => void;
  back: () => void;
  viewTerminal: (on: boolean) => void;
  browse: (on: boolean) => void;
  details: boolean;
  toggleDetails: () => void;
  tabs: ReactNode;
}) {
  const t = useText();
  return (
    <header className={task ? "at-bar" : "at-bar at-chat-head"}>
      <button className="app-button-ghost" title={t("back")} onClick={back}>
        <ArrowLeft size={16} />
      </button>
      <h1 title={title} className={task ? "at-fill" : "sr-only"}>
        {title}
      </h1>
      {tabs}
      {!task && switchable && (
        <ConversationModes
          id="at-chat"
          terminal={terminal}
          viewTerminal={viewTerminal}
        />
      )}
      {!task && (
        <>
          <button
            className="app-button-ghost at-chat-action"
            aria-label={t("history")}
            title={t("history")}
            onClick={() => browse(true)}
          >
            <History size={16} />
            <span>{t("historyShort")}</span>
          </button>
          <button
            className="app-button-ghost at-chat-action"
            aria-label={t("chatDetails")}
            title={t("chatDetails")}
            aria-pressed={details}
            onClick={toggleDetails}
          >
            <Info size={16} />
            <span>{t("detailsShort")}</span>
          </button>
          <button
            className="app-button-ghost at-chat-action"
            aria-label={t(group ? "roomSettings" : "edit")}
            title={t(group ? "roomSettings" : "edit")}
            onClick={settings}
          >
            {group ? <UsersRound size={16} /> : <Settings size={16} />}
            <span>
              {group ? t("groupMembers") + " · " + count : t("settings")}
            </span>
          </button>
        </>
      )}
    </header>
  );
}

export function ChatDetails({
  members,
  project,
}: {
  members: Profile[];
  project?: ProjectRef;
}) {
  const t = useText();
  return (
    <div className="at-details">
      <strong>{t("chatDetails")}</strong>
      {members.map((p) => (
        <div key={p.id}>
          {p.name} · {p.machine?.name ?? t("local")} · {provider(p.tool).label}
          <small>{p.role}</small>
        </div>
      ))}
      <div>
        {project?.name ?? t("chooseProject")}
        <small>{project?.path}</small>
      </div>
    </div>
  );
}
