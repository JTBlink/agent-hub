import type { ComponentProps, RefObject } from "react";
import type { useDraftImages } from "../../hooks/useDraftImages";
import type { useChatDraft } from "./useChatDraft";
import type { useChatDispatch } from "./useChatDispatch";
import type { Request } from "./dispatch";
import type { Profile } from "./model";
import { AttachImages, ChatImages } from "./ChatImages";
import { MessageInput } from "./MessageInput";
import { ChatTools } from "./ChatTools";
import { ContextPreview } from "./ContextPreview";
import { Pick } from "./parts";
import { useText } from "./text";

export function ChatComposer({
  usage,
  draft,
  actions,
  request,
  attachments,
  imageWarning,
  input,
  task,
  team,
  room,
  people,
  invalidProvider,
  openMember,
  ...tools
}: Pick<
  ComponentProps<typeof ChatTools>,
  | "task"
  | "team"
  | "room"
  | "recipients"
  | "invalid"
  | "incompatible"
  | "canSend"
  | "project"
  | "availableProjects"
  | "changeProject"
  | "settings"
  | "mode"
> & {
  usage?: import("./ContextMeter").Usage;
  draft: ReturnType<typeof useChatDraft>;
  actions: ReturnType<typeof useChatDispatch>;
  request?: Request;
  attachments: ReturnType<typeof useDraftImages>;
  imageWarning: string;
  input: RefObject<HTMLTextAreaElement | null>;
  people: Profile[];
  invalidProvider: boolean;
  openMember: (id: string) => void;
}) {
  const t = useText();
  const {
    body,
    images,
    handoff,
    transfer,
    options,
    toggle,
    edit,
    choice,
    changeModel,
    native,
    restore,
    thread,
  } = draft;
  const { pending, preview, show, send } = actions;
  const remoteImages =
    !!images.length && tools.recipients.some((p) => p.machine);
  const confirm =
    task || !!handoff || remoteImages || tools.recipients.length > 1;
  function prepare() {
    if (!tools.canSend || !request || attachments.pending.current) return;
    if (confirm) show(true);
    else void send(request);
  }
  return (
    <>
      {(imageWarning || attachments.error) && (
        <small role="alert">{imageWarning || attachments.error}</small>
      )}
      <ChatImages
        images={images}
        remove={
          preview || attachments.loading
            ? undefined
            : (key) => {
                attachments.remove(key);
                input.current?.focus();
              }
        }
      />
      {preview && request ? (
        <ContextPreview
          input={request}
          options={options}
          toggle={toggle}
          close={() => show(false)}
          send={() => {
            if (tools.canSend && !attachments.pending.current)
              void send(request);
          }}
        />
      ) : (
        <>
          {handoff && (
            <div className="at-line">
              <Pick
                label={t("roomTarget")}
                value={handoff.to}
                onChange={(to) => transfer({ ...handoff, to })}
                options={team
                  .filter((p) => p.id !== handoff.from)
                  .map((p) => [p.id, p.name])}
              />
              <button className="at-link" onClick={() => restore(thread)}>
                {t("cancel")}
              </button>
            </div>
          )}
          <MessageInput
            onPaste={attachments.onPaste}
            input={input}
            body={body}
            edit={edit}
            team={room && !handoff ? team : undefined}
            prepare={prepare}
            task={task}
          />
          <ChatTools
            usage={usage}
            {...tools}
            attach={
              <AttachImages
                images={attachments}
                focus={() => input.current?.focus()}
              />
            }
            modelPicker={{
              people,
              openMember,
              choice,
              change: changeModel,
              disabled: pending || invalidProvider,
            }}
            native={native}
            task={task}
            room={handoff ? undefined : room}
            team={team}
            confirm={confirm}
            preview={() => show(true)}
            prepare={prepare}
            settings={room ? undefined : tools.settings}
          />
        </>
      )}
    </>
  );
}
