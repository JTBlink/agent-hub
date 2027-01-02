import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChatSendButton } from "./ChatTools";
import { ChatEnvironment } from "./ChatEnvironment";
import { runHerdrAction } from "@app/herdr";
import { herdrTarget } from "../../integrations/herdr/contracts";
import { useDraftImages } from "../../hooks/useDraftImages";
import { readPaneSession } from "../../lib/terminalApi";
import { getErrorMessage } from "../../lib/error";
import { ChatStream } from "./ChatStream";
import { ChatTimeline } from "./ChatTimeline";
import { AttachImages, ChatImages } from "./ChatImages";
import { ContextMeter } from "./ContextMeter";
import { MessageInput } from "./MessageInput";
import { useChatSession } from "./useChatSession";
import { checkedLocal } from "./runtime";
import { quotedDraft, timeline } from "./sessionTimeline";
import { useText } from "./text";
import { prepareChatImages } from "./chatAttachments";
import { attachmentInstructions, type Delivery } from "./model";
import type { PaneDraft, WorkspacePane } from "./paneConversation";

// This is a viewer for an existing CLI, without a Bot profile or journal writes.
export function StandaloneChat(pane: WorkspacePane) {
  const { client, project, target, tool, back } = pane;
  const t = useText();
  const [row] = useState<Delivery>(() => ({
    id: client,
    member: client,
    name: project.name,
    tool,
    path: project.path,
    state: "sent",
    target: { local: { project_id: project.id, path: project.path, target } },
  }));
  const editor = useRef<((text: string) => void) | null>(null);
  const snapshot = useChatSession(row, true, client);
  const rows = timeline(undefined, snapshot);
  return (
    <section className="at-page at-conversation">
      <div className="at-chat">
        <ChatStream thread={client} count={rows.length} active>
          {!rows.length && (
            <p role="status">
              {snapshot?.live ? t("chatHint") : t("notReady")}
            </p>
          )}
          <ChatTimeline
            rows={rows}
            task={false}
            pending={false}
            terminal={false}
            team={[]}
            nativeBusy={() => {}}
            handoff={() => {}}
            view={back}
            delivery={row}
            quote={(text) => editor.current?.(text)}
            snapshot={snapshot}
          />
        </ChatStream>
        {snapshot?.live ? (
          <PaneInput
            key={snapshot.sessionId}
            pane={pane}
            row={row}
            snapshot={snapshot}
            editor={editor}
          />
        ) : (
          <div className="at-compose">
            <button className="at-link" onClick={back}>
              {t("terminal")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function PaneInput({
  pane,
  row,
  snapshot,
  editor,
}: {
  pane: WorkspacePane;
  row: Delivery;
  snapshot: import("./sessionTimeline").SessionSnapshot;
  editor: React.RefObject<((text: string) => void) | null>;
}) {
  const t = useText();
  const { t: translate } = useTranslation();
  const { client, tool, target, draft } = pane;
  const input = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(false);
  const [value, setValue] = useState<PaneDraft>(() =>
    draft.current?.session === snapshot.sessionId
      ? draft.current
      : { session: snapshot.sessionId, body: "", images: [] },
  );
  const { pending = false, error } = value;
  function update(next: PaneDraft) {
    draft.current = next;
    draft.notify?.(next);
  }
  function edit(body: string, images = value.images) {
    if (!draft.current?.pending)
      update({ session: snapshot.sessionId, body, images });
  }
  const images = useDraftImages(
    value.images,
    (next) => edit(value.body, next),
    pending,
    snapshot.sessionId,
  );
  useLayoutEffect(() => {
    mounted.current = true;
    // An earlier view may still be awaiting the receipt for this session.
    draft.notify = setValue;
    if (draft.current?.session === snapshot.sessionId) setValue(draft.current);
    else draft.current = undefined;
    input.current?.focus();
    return () => {
      mounted.current = false;
      draft.notify = undefined;
    };
  }, [draft, snapshot.sessionId]);
  useLayoutEffect(() => {
    editor.current = (text) => {
      if (pending) return;
      const next = quotedDraft(value.body, text);
      if (next.length > 8000) return update({ ...value, error: t("tooLong") });
      edit(next);
      input.current?.focus();
    };
    return () => {
      editor.current = null;
    };
  });
  const canSend =
    !pending &&
    !images.loading &&
    (!!value.body.trim() || !!value.images.length);
  async function send() {
    if (
      !canSend ||
      draft.current?.pending ||
      images.pending.current ||
      !row.target ||
      !("local" in row.target)
    )
      return;
    const sending = { ...value, pending: true, error: undefined };
    update(sending);
    let result: PaneDraft = value;
    let submitted = false;
    try {
      const paths = value.images.length
        ? await prepareChatImages(value.images, t)
        : [];
      const prompt = [attachmentInstructions(paths), value.body.trim()]
        .filter(Boolean)
        .join("\n\n");
      if (new TextEncoder().encode(prompt).length > 32768)
        throw new Error(t("tooLong"));
      const current = await readPaneSession(client, tool, snapshot.cursor);
      if (!current?.live || current.sessionId !== snapshot.sessionId)
        throw new Error(t("changed"));
      const live = await checkedLocal(
        row.target.local,
        row,
        t,
        false,
        current.sessionId,
      );
      if (!mounted.current) return;
      if (
        live.attention_kind ||
        !["done", "idle", "working"].includes(live.agent_status ?? "")
      )
        throw new Error(t("notReady"));
      submitted = true;
      await runHerdrAction(
        herdrTarget(target.session, live),
        "continue_prompt",
        prompt,
      );
      result = { session: snapshot.sessionId, body: "", images: [] };
    } catch (e) {
      result = {
        ...value,
        error: submitted
          ? translate("agentSidebar.unconfirmed")
          : getErrorMessage(e, t("failed")),
      };
    } finally {
      if (draft.current === sending) update(result);
      if (mounted.current) requestAnimationFrame(() => input.current?.focus());
    }
  }
  return (
    <>
      <div className="at-compose" inert={pending}>
        {(error || images.error) && (
          <small role="alert">{error || images.error}</small>
        )}
        <ChatImages
          images={value.images}
          remove={images.loading ? undefined : images.remove}
        />
        <MessageInput
          input={input}
          body={value.body}
          edit={edit}
          prepare={() => void send()}
          onPaste={images.onPaste}
          task={false}
        />
        <div className="at-line at-tools">
          <AttachImages images={images} focus={() => input.current?.focus()} />
          <small className="at-fill">{pending ? t("sending") : ""}</small>
          <ContextMeter usage={snapshot.turns?.at(-1)?.contextUsage} />
          <ChatSendButton
            action={t("sendNow")}
            canSend={canSend}
            prepare={() => void send()}
          />
        </div>
      </div>
      <ChatEnvironment project={pane.project} />
    </>
  );
}
