import { ContextMeter } from "../../../src/features/agent-team/ContextMeter";
import {
  AttachImages,
  ChatImages,
} from "../../../src/features/agent-team/ChatImages";
import { useDraftImages } from "../../../src/hooks/useDraftImages";
import { useText } from "../../../src/features/agent-team/text";
import { ChatModelPicker } from "../../../src/features/agent-team/ChatModelPicker";
import { hasModelCatalog } from "../../../src/lib/chatModels";
import { examples } from "../workflows/modelChoices";
import { useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  SlidersHorizontal,
  Check,
  FolderOpen,
} from "lucide-react";
import { sessionProviders } from "../../../src/lib/terminalAgents";
import { IconButton, Select } from "./parts";
import type { Chat, Person, Room } from "./model";

type Props = {
  chat: Chat;
  room?: Room;
  person: Person;
  people: Person[];
  members: Person[];
  chosen: Person[] | null;
  confirm: boolean;
  ask: (value: boolean) => void;
  mentions: boolean;
  show: (value: boolean) => void;
  native: boolean;
  available: boolean;
  settings: () => void;
  openMember: (id: string) => void;
  replyMode: (id: string) => void;
  update: (patch: Partial<Chat>) => void;
  edit: (draft: string) => void;
  submit: () => void;
};
export function ChatComposer({
  chat,
  room,
  person,
  people,
  settings,
  openMember,
  replyMode,
  update,
  members,
  chosen,
  confirm,
  ask,
  mentions,
  show,
  native,
  available,
  edit,
  submit,
}: Props) {
  const [picker, pick] = useState(false);
  const [context, inspect] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const t = useText();
  const images = useDraftImages(
    chat.images ?? [],
    (next) => {
      update({ images: next });
      ask(false);
    },
    false,
    chat.id,
  );
  const warning =
    images.items.length && chosen
      ? !chosen.length
        ? t("imageRecipient")
        : chosen.some((p) => p.host !== "本机") &&
            !(native && !room && ["Codex", "Claude Code"].includes(person.tool))
          ? t("imageLocalOnly")
          : ""
      : "";
  const disabled =
    (!chat.draft.trim() && !images.items.length) ||
    !chosen ||
    images.loading ||
    !!warning;
  const projects = [...new Set(members.flatMap((m) => m.projects))];
  const name = room?.name ?? person.name;
  const tool = sessionProviders.find((p) => p.label === person.tool);
  const mention = (s: string) => {
    edit(chat.draft.replace(/[@＠]$/, "") + "@" + s + " ");
    input.current?.focus();
  };
  return (
    <div className="compose column">
      {confirm && (
        <div className="note line wrap">
          发送给 {chosen?.map((m) => m.name).join("、")}，每位成员分别消耗
          Token。
          <button className="accent" onClick={() => ask(false)}>
            取消
          </button>
        </div>
      )}
      {context && (
        <div className="note">
          <b>本轮上下文</b>
          <p>
            {chat.project || "普通聊天"} · 当前会话 {chat.lines.length} 条消息
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={chat.context !== false}
              onChange={(e) => update({ context: e.target.checked })}
            />
            使用成员的职责与长期记忆
          </label>
        </div>
      )}
      {picker && (
        <div className="choose">
          {["", ...projects].map((p) => (
            <button
              key={p}
              onClick={() => {
                update({ project: p });
                pick(false);
              }}
            >
              {p || "普通聊天"}
              {p === chat.project && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
      {mentions && room && (
        <div className="choose">
          {[...members.map((m) => m.name), "所有人"].map((s) => (
            <button key={s} onClick={() => mention(s)}>
              @{s}
            </button>
          ))}
        </div>
      )}
      <div className="editor">
        {(warning || images.error) && (
          <small role="alert">{warning || images.error}</small>
        )}
        <ChatImages
          images={images.items}
          remove={images.loading ? undefined : images.remove}
        />
        <textarea
          onPaste={images.onPaste}
          ref={input}
          rows={2}
          aria-label="消息内容"
          placeholder={
            room
              ? "输入消息，@ 成员邀请回复…"
              : "给 " + name + " 发消息或粘贴图片…"
          }
          value={chat.draft}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if (!disabled && !images.pending.current) submit();
            }
            if (e.key === "Escape") {
              ask(false);
              show(false);
              inspect(false);
              pick(false);
            }
          }}
        />
        <div className="line wrap">
          <button
            className="subtle"
            onClick={() => {
              pick(!picker);
              inspect(false);
            }}
          >
            <FolderOpen size={15} />
            {chat.project || "普通聊天"}
          </button>
          <AttachImages images={images} focus={() => input.current?.focus()} />
          {room ? (
            <>
              <IconButton title="提及成员" onClick={() => show(!mentions)}>
                <AtSign />
              </IconButton>
              <Select
                label="回复方式"
                value={room.replyTo}
                options={[
                  ["mentions", "仅 @ 回复"],
                  ...members.map((m) => [m.id, m.name + " 回复"]),
                  ["all", "全员回复"],
                ]}
                set={(id) => {
                  replyMode(id);
                  ask(false);
                }}
              />
            </>
          ) : null}
          <span className="grow" />
          <IconButton
            title="本轮上下文"
            active={context}
            onClick={() => {
              inspect(!context);
              pick(false);
            }}
          >
            <SlidersHorizontal />
          </IconButton>
          {(room || !chosen) && (
            <small className="hint">
              {!chosen ? (
                "请检查提及的成员"
              ) : room ? (
                chosen.length ? (
                  chosen[0].id === room.replyTo &&
                  chosen.length === 1 ? null : (
                    chosen.map((p) => p.name).join(" · ")
                  )
                ) : (
                  <button onClick={() => replyMode(members[0].id)}>
                    改由 {members[0].name} 默认回复
                  </button>
                )
              ) : (
                "Enter 发送"
              )}
            </small>
          )}
          {available && !chat.lines.length && tool?.id !== "custom_acp" ? (
            <Select
              label="执行模式"
              value={native ? "原生聊天" : "终端托管"}
              options={[["原生聊天"], ["终端托管"]]}
              set={(value) => update({ native: value === "原生聊天" })}
            />
          ) : (
            native && <small>原生聊天</small>
          )}
          {!room &&
          person.host === "本机" &&
          native &&
          available &&
          tool &&
          hasModelCatalog(tool.id) ? (
            <ChatModelPicker
              key={tool.id}
              tool={tool.id}
              choice={chat.choice}
              change={(choice) => update({ choice })}
              settings={settings}
              openMember={openMember}
              people={people.map((p) => ({
                ...p,
                tool:
                  sessionProviders.find((v) => v.label === p.tool)?.id ??
                  "codex",
              }))}
              load={async (id) =>
                examples[id].map((label, i) => ({
                  model: label,
                  label,
                  efforts: ["low", "medium", "high", "xhigh"],
                  effort: "low",
                  isDefault: i === 0,
                  fastTier: id === "codex" ? "fast" : null,
                }))
              }
            />
          ) : (
            !room && (
              <button className="subtle" onClick={settings}>
                {person.tool}
              </button>
            )
          )}
          {!room && (
            <ContextMeter
              usage={
                chat.lines.length ? { used: 32200, limit: 500000 } : undefined
              }
            />
          )}
          <button
            className="send"
            aria-label={
              confirm ? "确认发送" : chosen && !chosen.length ? "保存" : "发送"
            }
            disabled={disabled}
            onClick={() => submit()}
          >
            {confirm ? "确认发送" : <ArrowUp size={18} />}
          </button>
        </div>
      </div>
      {!room && (
        <small className="line chat-env">
          {person.host} · {chat.project || "普通聊天"}
        </small>
      )}
    </div>
  );
}
