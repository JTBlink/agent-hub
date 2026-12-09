import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { useAgentSidebarSkills } from "../hooks/useAgentSidebarSkills";
import type { ProjectSkill } from "../lib/tauri";
import { AgentDeliveryInput } from "./AgentDeliveryFooter";
import {
  AgentSidebarSkillSuggestions,
  type SkillSuggestion,
} from "./AgentSidebarSkillSuggestions";

interface Mention {
  query: string;
  start: number;
  end: number;
}

const SKILL_NAME = /^[\p{L}\p{N}_.:-]+$/u;

function mentionAt(input: HTMLTextAreaElement): Mention | undefined {
  const { selectionStart, selectionEnd, value } = input;
  if (selectionStart !== selectionEnd) return;
  const match = /(?:^|[^A-Za-z0-9_$\\])\$([\p{L}\p{N}_.:-]*)$/u.exec(
    value.slice(0, selectionStart),
  );
  if (!match) return;
  const [, query] = match;
  const suffix = /^[\p{L}\p{N}_.:-]*/u.exec(value.slice(selectionStart));
  return {
    start: selectionStart - query.length - 1,
    end: selectionStart + (suffix?.[0].length ?? 0),
    query,
  };
}

function matchingSkills(skills: ProjectSkill[], query: string) {
  const byName = new Map<string, SkillSuggestion>();
  const needle = query.toLowerCase();
  for (const { name, dir_name, description } of skills) {
    const token = SKILL_NAME.test(name) ? name : dir_name;
    if (
      SKILL_NAME.test(token) &&
      !byName.has(token) &&
      `${token} ${name} ${description ?? ""}`.toLowerCase().includes(needle)
    ) {
      byName.set(token, { name: token, description });
    }
  }
  return [...byName.values()].sort(
    (a, b) =>
      Number(b.name.toLowerCase().startsWith(needle)) -
        Number(a.name.toLowerCase().startsWith(needle)) ||
      a.name.localeCompare(b.name),
  );
}

interface Props extends Omit<
  ComponentProps<typeof AgentDeliveryInput>,
  "ref" | "value" | "onChange"
> {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  visible: boolean;
  agent?: string;
  projectId?: string;
  worktreePath?: string;
  value: string;
  onChange: (value: string) => void;
}

export function AgentSidebarPromptInput({
  inputRef,
  visible,
  agent,
  projectId,
  worktreePath,
  value,
  onChange,
  onKeyDown,
  ...props
}: Props) {
  const { t } = useTranslation();
  const listId = useId();
  const [mention, setMention] = useState<Mention & { lookup: number }>();
  const [index, setIndex] = useState(0);
  const sequence = useRef(0);
  const nextCaret = useRef<number>(undefined);
  const open = visible && !props.disabled && !!agent && !!mention;
  const { skills, loading, failed } = useAgentSidebarSkills(
    open ? mention.lookup : undefined,
    agent,
    projectId,
    worktreePath,
  );
  const options = open ? matchingSkills(skills, mention.query) : [];
  const active = Math.min(index, options.length - 1);
  const close = () => setMention(undefined);

  useLayoutEffect(() => {
    const caret = nextCaret.current;
    if (caret === undefined) return;
    nextCaret.current = undefined;
    inputRef.current?.setSelectionRange(caret, caret);
  }, [inputRef, mention, value]);

  const updateMention = (input: HTMLTextAreaElement) => {
    const next = mentionAt(input);
    if (
      next?.query === mention?.query &&
      next?.start === mention?.start &&
      next?.end === mention?.end
    )
      return;
    if (next) {
      setMention({ ...next, lookup: mention?.lookup ?? ++sequence.current });
      setIndex(0);
    } else {
      close();
    }
  };

  const choose = (name: string) => {
    if (!mention) return;
    const suffix = value.slice(mention.end);
    const insertion = `$${name}${suffix ? "" : " "}`;
    nextCaret.current = mention.start + insertion.length;
    onChange(value.slice(0, mention.start) + insertion + suffix);
    close();
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, nativeEvent } = event;
    if (
      open &&
      !nativeEvent.isComposing &&
      nativeEvent.keyCode !== 229 &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      if (key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      const option = options[active];
      if (
        (key === "Tab" && option) ||
        (key === "Enter" && (loading || option))
      ) {
        event.preventDefault();
        if (!event.repeat && option) choose(option.name);
        return;
      }
      if (key === "Tab") close();
      if (options.length && (key === "Home" || key === "End")) {
        event.preventDefault();
        setIndex(key === "Home" ? 0 : options.length - 1);
        return;
      }
      if (options.length && (key === "ArrowDown" || key === "ArrowUp")) {
        event.preventDefault();
        const step = key === "ArrowDown" ? 1 : -1;
        setIndex((active + step + options.length) % options.length);
        return;
      }
    }
    onKeyDown?.(event);
  };

  return (
    <>
      <AgentDeliveryInput
        {...props}
        ref={inputRef}
        value={value}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-autocomplete="list"
        onChange={(event) => {
          onChange(event.currentTarget.value);
          if (!(
            "isComposing" in event.nativeEvent && event.nativeEvent.isComposing
          ))
            updateMention(event.currentTarget);
        }}
        onCompositionStart={close}
        onCompositionEnd={(event) => updateMention(event.currentTarget)}
        onSelect={(event) => {
          if (mention) updateMention(event.currentTarget);
        }}
        onBlur={close}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <AgentSidebarSkillSuggestions
          id={listId}
          anchor={inputRef}
          options={options}
          active={active}
          status={
            loading
              ? t("common.loading")
              : failed
                ? t("agentSidebar.skillLoadFailed")
                : options.length
                  ? ""
                  : t("agentSidebar.noSkillMatches")
          }
          onChoose={choose}
        />
      )}
    </>
  );
}
