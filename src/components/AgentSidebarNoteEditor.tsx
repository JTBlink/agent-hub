import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AgentSidebarNote } from "../hooks/useAgentSidebarComposer";

export function AgentSidebarNoteEditor({
  note,
  disabled,
  onSave,
  onCancel,
}: {
  note: AgentSidebarNote;
  disabled: boolean;
  onSave: (note: AgentSidebarNote) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(note.title);
  const [text, setText] = useState(note.text);
  const titleField = useRef<HTMLInputElement>(null);
  useEffect(() => titleField.current?.focus(), []);
  return (
    <form
      className="space-y-2 rounded-md border border-border-subtle bg-background p-3 text-xs"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && title.trim() && text.trim())
          onSave({ id: note.id, title: title.trim(), text: text.trim() });
      }}
    >
      <label className="block space-y-1">
        <span>{t("agentSidebar.cardTitle")}</span>
        <input
          ref={titleField}
          className="app-input w-full"
          value={title}
          disabled={disabled}
          onChange={(event) => setTitle(event.target.value)}
          required
        />
      </label>
      <label className="block space-y-1">
        <span>{t("agentSidebar.cardContent")}</span>
        <textarea
          className="app-input min-h-20 w-full resize-y"
          value={text}
          disabled={disabled}
          onChange={(event) => setText(event.target.value)}
          required
        />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="app-button-ghost" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          className="app-button-secondary"
          disabled={disabled || !title.trim() || !text.trim()}
        >
          {t("common.save")}
        </button>
      </div>
    </form>
  );
}
