import { useEffect, useRef, useState } from "react";
import { Conversation } from "./Conversation";
import { StandaloneChat } from "./StandaloneChat";
import { paneConversation, type WorkspacePane } from "./paneConversation";
import { useBook, workspace } from "./store";
import { useText } from "./text";
import "./team.css";

export default function WorkspaceChat(pane: WorkspacePane) {
  const t = useText();
  const role = t("defaultRole");
  const { record, busy, error } = useBook();
  const selection = useRef<string | undefined>(undefined);
  const [loaded, ready] = useState(false);
  useEffect(() => {
    let live = true;
    void workspace.load(role).then(() => {
      if (live) ready(true);
    });
    return () => {
      live = false;
    };
  }, [role]);
  const book = record?.data;
  const content = () => {
    if (error)
      return (
        <p role="alert">
          {error}{" "}
          <button className="at-link" onClick={() => void workspace.load(role)}>
            {t("reload")}
          </button>
        </p>
      );
    if (!book || !loaded) return <p role="status">{t("loading")}</p>;
    const chat = paneConversation(book, pane);
    if (chat === "unavailable") return <p role="alert">{t("changed")}</p>;
    if (!chat) return <StandaloneChat {...pane} />;
    return (
      <fieldset className="at-work" disabled={busy} aria-busy={busy}>
        <Conversation
          key={chat.thread.id}
          embedded
          book={book}
          projects={[pane.project]}
          person={chat.person}
          threadId={chat.thread.id}
          selection={selection}
          back={pane.back}
          settings={pane.back}
          openTask={pane.back}
          openMember={pane.back}
        />
      </fieldset>
    );
  };
  return (
    <div className="at-root">
      <div className="at-main">{content()}</div>
    </div>
  );
}
