import { useRef, useState, useLayoutEffect, type RefObject } from "react";
import { AtSign } from "lucide-react";
import { MemberLine } from "./parts";
import type { Profile } from "./model";
import { useText } from "./text";

function resize(field: HTMLTextAreaElement) {
  field.style.height = "auto";
  field.style.height = field.scrollHeight + "px";
}

export function MessageInput({
  input,
  onPaste,
  body,
  edit,
  team,
  task,
  prepare,
}: {
  onPaste: React.ClipboardEventHandler<HTMLTextAreaElement>;
  input: RefObject<HTMLTextAreaElement | null>;
  body: string;
  edit: (text: string) => void;
  team?: Profile[];
  task: boolean;
  prepare: () => void;
}) {
  const t = useText();
  const [hidden, hide] = useState(false);
  const [current, choose] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    resize(field);
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== field.clientWidth) {
        width = field.clientWidth;
        if (width) resize(field);
      }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [body, input]);
  const token =
    team && !hidden && body.match(/(?:^|[^\w./+\-@＠])[@＠]([^@＠\n]*)$/u)?.[1];
  const choices =
    team && typeof token === "string"
      ? [...team.map((m) => m.name), "everyone"].filter((name) =>
          name.toLowerCase().startsWith(token.toLowerCase()),
        )
      : [];
  function select(name: string) {
    if (typeof token !== "string") return;
    edit(body.slice(0, -token.length - 1) + "@" + name + " ");
    choose(0);
    hide(true);
    input.current?.focus();
  }
  return (
    <>
      {!!choices.length && (
        <div
          className="at-options"
          ref={list}
          role="listbox"
          aria-label={t("mention")}
        >
          {choices.map((name, i) => {
            const person = team?.find((p) => p.name === name);
            return (
              <button
                className="at-row"
                key={name}
                role="option"
                aria-selected={current === i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(name)}
              >
                {person ? <MemberLine person={person} /> : "@everyone"}
              </button>
            );
          })}
        </div>
      )}
      <div className="at-input">
        <textarea
          ref={input}
          onPaste={onPaste}
          rows={2}
          value={body}
          maxLength={8000}
          onChange={(e) => {
            edit(e.target.value);
            hide(false);
            choose(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
              return;
            if (e.key === "Escape") hide(true);
            if (
              choices.length &&
              (e.key === "ArrowDown" || e.key === "ArrowUp")
            ) {
              e.preventDefault();
              const next =
                (current + choices.length + (e.key === "ArrowDown" ? 1 : -1)) %
                choices.length;
              choose(next);
              list.current?.children[next]?.scrollIntoView({
                block: "nearest",
              });
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (choices[current]) select(choices[current]);
              else prepare();
            }
          }}
          placeholder={
            team ? t("roomPlaceholder") : t(task ? "placeholder" : "chatHint")
          }
          aria-label={t("message")}
        />
        {team && (
          <button
            className="app-button-ghost"
            title={t("mention")}
            aria-label={t("mention")}
            onClick={() => {
              if (choices.length) hide(true);
              else {
                const start = body.trimEnd();
                edit((start ? start + " " : "") + "@");
                hide(false);
                choose(0);
              }
              input.current?.focus();
            }}
          >
            <AtSign size={16} />
          </button>
        )}
      </div>
    </>
  );
}
