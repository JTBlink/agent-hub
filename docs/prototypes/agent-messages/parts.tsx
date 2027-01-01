import { sessionProviders } from "../../../src/lib/terminalAgents";
import { useState, type ReactNode } from "react";
import {
  Bot,
  Users,
  MessagesSquare,
  Check,
  ChevronRight,
  ArrowUpRight,
  ClipboardCheck,
  CircleDashed,
  LoaderCircle,
  CheckCircle2,
} from "lucide-react";
import { type Person, type Job, states, projects } from "./model";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
export function Face({
  kind = "person",
  big = false,
}: {
  kind?: string;
  big?: boolean;
}) {
  const Icon = kind === "team" ? Users : kind === "room" ? MessagesSquare : Bot;
  return (
    <span className={"face " + kind + (big ? " big" : "")}>
      <Icon size={big ? 23 : 18} />
    </span>
  );
}
export function IconButton({
  title,
  children,
  onClick,
  active,
}: {
  title: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      className="icon"
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export function Select({
  value,
  options,
  set,
  label,
}: {
  value: string;
  options: string[][];
  set: (v: string) => void;
  label: string;
}) {
  return (
    <ThemedSelect
      aria-label={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      {options.map(([id, text]) => (
        <option key={id} value={id}>
          {text ?? id}
        </option>
      ))}
    </ThemedSelect>
  );
}
export function Badge({ stage }: { stage: number }) {
  const Icon = [CircleDashed, LoaderCircle, ClipboardCheck, CheckCircle2][
    stage
  ];
  return (
    <span className={"badge s" + stage}>
      <Icon size={14} />
      {states[stage]}
    </span>
  );
}
export function TaskLine({
  job,
  open,
  compact = false,
}: {
  job: Job;
  open: () => void;
  compact?: boolean;
}) {
  return (
    <button className={"taskline " + (compact ? "compact" : "")} onClick={open}>
      <span className="grow">
        <span className="line">
          <small>#{job.id}</small>
          <b>{job.name}</b>
        </span>
        <small>
          {job.project} · {job.source}
        </small>
      </span>
      <Badge stage={job.stage} />
      {compact ? <ArrowUpRight size={15} /> : <ChevronRight size={15} />}
    </button>
  );
}
export function PeoplePick({
  people,
  ids,
  set,
  lead = false,
}: {
  people: Person[];
  ids: string[];
  set: (v: string[]) => void;
  lead?: boolean;
}) {
  return (
    <div className="blocklist">
      {people.map((m) => (
        <button
          type="button"
          key={m.id}
          className="row"
          disabled={lead && m.id === "coco"}
          onClick={() =>
            set(
              ids.includes(m.id)
                ? ids.filter((i) => i !== m.id)
                : [...ids, m.id],
            )
          }
        >
          <Face />
          <span className="grow">
            <b>{m.name}</b>
            <small>
              {m.role} · {m.host}
            </small>
          </span>
          {lead && m.id === "coco" ? (
            "队长"
          ) : ids.includes(m.id) ? (
            <Check className="accent" size={17} />
          ) : null}
        </button>
      ))}
    </div>
  );
}
export function AgentForm({
  person,
  save,
  people,
  cancel,
}: {
  person: Person;
  save: (p: Person) => void;
  people: Person[];
  cancel: () => void;
}) {
  const [p, set] = useState(person);
  const patch = (v: Partial<Person>) => set({ ...p, ...v });
  const invalid =
    !p.name.trim() ||
    /[@＠]|^(all|everyone|所有人)$/i.test(p.name.trim()) ||
    people.some(
      (a) =>
        a.id !== p.id && a.name.toLowerCase() === p.name.trim().toLowerCase(),
    );
  return (
    <div className="form">
      <h2>{people.some((a) => a.id === p.id) ? "Agent 设置" : "新建 Agent"}</h2>
      <label>
        名称
        <input
          className="app-input"
          value={p.name}
          maxLength={32}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </label>
      {invalid && p.name && (
        <small>请使用唯一的名称，避开群聊点名关键字。</small>
      )}
      <label>
        职责与工作方式
        <textarea
          value={p.role}
          rows={2}
          onChange={(e) => patch({ role: e.target.value })}
        />
      </label>
      <div className="line wrap">
        <label className="grow">
          执行机器
          <Select
            label="执行机器"
            value={p.host}
            set={(host) => patch({ host })}
            options={[["本机"], ["build-01"], ["mac-mini"]]}
          />
        </label>
        <label className="grow">
          执行工具
          <Select
            label="执行工具"
            value={p.tool}
            set={(tool) => patch({ tool })}
            options={sessionProviders.map(({ label }) => [label])}
          />
        </label>
      </div>
      <h3>关联项目</h3>
      <div className="line wrap">
        {projects.map((name) => (
          <label className="check" key={name}>
            <input
              type="checkbox"
              checked={p.projects.includes(name)}
              onChange={(e) =>
                patch({
                  projects: e.target.checked
                    ? [...p.projects, name]
                    : p.projects.filter((n) => n !== name),
                })
              }
            />
            {name}
          </label>
        ))}
      </div>
      {p.projects.map((project) => (
        <details key={project} className="project-notes">
          <summary>{project} · 项目记忆</summary>
          <textarea
            rows={2}
            aria-label={project + " 项目记忆"}
            placeholder="仅在此项目中使用"
            value={p.notes?.[project] ?? ""}
            onChange={(e) =>
              patch({ notes: { ...p.notes, [project]: e.target.value } })
            }
          />
        </details>
      ))}
      <label>
        技能
        <input
          className="app-input"
          value={p.skills}
          onChange={(e) => patch({ skills: e.target.value })}
        />
      </label>
      <label>
        长期记忆
        <textarea
          value={p.memory}
          rows={3}
          onChange={(e) => patch({ memory: e.target.value })}
        />
      </label>
      {p.id !== "coco" && (
        <label className="check">
          <input
            type="checkbox"
            checked={p.team}
            onChange={(e) => patch({ team: e.target.checked })}
          />
          加入自动化小队
        </label>
      )}
      <div className="actions">
        <button onClick={cancel}>取消</button>
        <button
          className="app-button-primary"
          disabled={invalid || !p.role.trim()}
          onClick={() => save({ ...p, name: p.name.trim() })}
        >
          保存
        </button>
      </div>
    </div>
  );
}
