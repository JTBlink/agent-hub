import { useRef, useState } from "react";
import { ArrowUp, AtSign, Users } from "lucide-react";
import { available, hosts, type Member } from "./agentData";
import { Avatar } from "./AgentProfile";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { audience } from "./groupData";

export function GroupComposer({
  people,
  replyTo,
  setReplyTo,
  draft,
  edit,
  send,
}: {
  people: Member[];
  replyTo: string;
  setReplyTo: (value: string) => void;
  draft: string;
  edit: (s: string) => void;
  send: (s: string) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [index, setIndex] = useState(0);
  const [show, toggle] = useState(false);
  const partial = draft.match(/[@＠]([^@＠\n]*)$/)?.[1];
  const candidates = [...people.map((p) => p.name), "所有人"].filter((name) =>
    name.toLowerCase().startsWith(partial?.toLowerCase() ?? ""),
  );
  const menu = show && partial !== undefined && candidates.length > 0;
  const [confirming, confirm] = useState(false);
  const { targets: selected, all, invalid } = audience(draft, people, replyTo);
  const online = selected.filter(available);
  const count = online.length;
  function mention(name: string) {
    edit(
      (menu && partial !== undefined
        ? draft.slice(0, -partial.length - 1)
        : draft) +
        "@" +
        name +
        " ",
    );
    toggle(false);
    setIndex(0);
    input.current?.focus();
  }
  function submit() {
    if (!draft.trim() || invalid) return;
    if (all && count && !confirming) {
      confirm(true);
      return;
    }
    confirm(false);
    send(draft.trim());
    toggle(false);
    setIndex(0);
  }
  return (
    <div className="gc-compose">
      {confirming && (
        <section
          className="gc-confirm"
          aria-label="确认邀请全员回复"
          onKeyDown={(e) => {
            if (e.key === "Escape") confirm(false);
          }}
        >
          <p className="gc-preview">{draft}</p>
          <p>
            将邀请 {count}{" "}
            位在线成员分别回复一次。每位成员都会单独处理这条消息，增加 Token
            用量。
          </p>
          <b>{online.map((m) => m.name).join("、")}</b>
          {count !== selected.length && (
            <small>{selected.length - count} 位离线成员不会收到请求。</small>
          )}
          <div className="line wrap">
            <button
              className="app-button-secondary"
              onClick={() => confirm(false)}
            >
              取消
            </button>
            <span className="grow" />
            <button className="app-button-primary" onClick={submit}>
              确认邀请 {count} 位成员
            </button>
          </div>
        </section>
      )}
      <div hidden={confirming} className="gc-input">
        {menu && (
          <div className="gc-menu" role="listbox" aria-label="选择提及成员">
            {candidates.map((name, i) => {
              const m = people.find((p) => p.name === name);
              return (
                <button
                  role="option"
                  key={name}
                  aria-selected={index === i}
                  ref={(node) => {
                    if (index === i) node?.scrollIntoView({ block: "nearest" });
                  }}
                  className="line"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => mention(name)}
                >
                  {m ? <Avatar person={m} size={24} /> : <Users size={20} />}
                  <span className="grow">{name}</span>
                  <small>{m ? hosts[m.host] : "邀请全群回复"}</small>
                </button>
              );
            })}
          </div>
        )}
        <textarea
          ref={input}
          rows={2}
          aria-label="群聊消息"
          placeholder="输入消息，@ 成员或 @所有人 邀请回复…"
          value={draft}
          onChange={(e) => {
            edit(e.target.value);
            setIndex(0);
            toggle(true);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") toggle(false);
            if (menu && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setIndex(
                (index + (e.key === "ArrowDown" ? 1 : -1) + candidates.length) %
                  candidates.length,
              );
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (menu && candidates[index]) mention(candidates[index]);
              else submit();
            }
          }}
        />
        <div className="line wrap">
          <button
            className="app-button-ghost"
            title="提及成员"
            onClick={() => {
              if (menu) {
                toggle(false);
                return;
              }
              edit(draft + "@");
              setIndex(0);
              toggle(true);
              input.current?.focus();
            }}
          >
            <AtSign size={16} />
          </button>
          <div className="gc-reply">
            <ThemedSelect
              aria-label="回复方式"
              className="gc-reply-mode"
              value={replyTo}
              onChange={(e) => setReplyTo(e.target.value)}
            >
              <option value="mentions">仅被 @ 时回复</option>
              {people.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} 回复
                </option>
              ))}
              <option value="all">全员回复</option>
            </ThemedSelect>
          </div>
          <small className="grow" aria-live="polite">
            {invalid
              ? "请检查点名的成员"
              : !selected.length
                ? "仅记录消息"
                : count
                  ? "将邀请 " + count + " 位回复"
                  : "已点名成员离线"}
          </small>
          <button
            title="发送群消息"
            className="app-button-primary"
            onClick={submit}
            disabled={!draft.trim() || invalid}
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
