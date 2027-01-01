import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import type { TaskGroup as Group } from "../lib/automationGroups";
type Task = { id: string; name: string; group: string };
export function AutomationGroupEditor({
  group,
  groups,
  tasks,
  save,
}: {
  group: Group;
  groups: Group[];
  tasks: Task[];
  save: (name: string, members: string[]) => void;
}) {
  const { t: tr } = useTranslation();
  const loose = { id: "", name: tr("automation.groups.loose") };
  const [value, setName] = useState(group.name);
  const [selected, check] = useState(
    tasks.filter((t) => t.group === group.id).map((t) => t.id),
  );
  const [removing, remove] = useState(false);
  const name = value.trim();
  const duplicate = [...groups, loose].some(
    (g) => g.id !== group.id && g.name.toLowerCase() === name.toLowerCase(),
  );
  if (removing)
    return (
      <>
        <p>{tr("automation.groups.confirm", { name: group.name })}</p>
        <div className="line">
          <button
            className="app-button-secondary"
            onClick={() => remove(false)}
          >
            {tr("automation.groups.cancel")}
          </button>
          <button className="app-button-primary" onClick={() => save("", [])}>
            {tr("automation.groups.remove")}
          </button>
        </div>
      </>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name && !duplicate) save(name, selected);
      }}
    >
      <label>
        {tr("automation.groups.name")}
        <input
          className="app-input"
          data-initial-focus
          placeholder={tr("automation.groups.example")}
          maxLength={40}
          value={value}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {duplicate && <p role="alert">{tr("automation.groups.duplicate")}</p>}
      <p>{tr("automation.groups.selection", { total: selected.length })}</p>
      <div className="member-list">
        {tasks.map((t) => (
          <label key={t.id}>
            <input
              type="checkbox"
              checked={selected.includes(t.id)}
              onChange={(e) =>
                check(
                  e.target.checked
                    ? [...selected, t.id]
                    : selected.filter((id) => id !== t.id),
                )
              }
            />
            <span className="grow">{t.name}</span>
            <small>
              {groups.find((g) => g.id === t.group)?.name ?? loose.name}
            </small>
          </label>
        ))}
      </div>
      <div className="line">
        {group.name && (
          <button
            className="app-button-ghost"
            type="button"
            onClick={() => remove(true)}
          >
            <Trash2 size={14} />
            {tr("automation.groups.delete")}
          </button>
        )}
        <span className="grow" />
        <button disabled={!name || duplicate} className="app-button-primary">
          {tr("automation.groups.save")}
        </button>
      </div>
    </form>
  );
}
