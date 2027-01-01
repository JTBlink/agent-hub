import { useState } from "react";
import {
  Bot,
  SearchCheck,
  Wrench,
  ScanEye,
  MonitorCheck,
  Boxes,
  BookOpen,
  Users,
  Check,
} from "lucide-react";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { AgentPage } from "./AgentPage";
import {
  available,
  hosts,
  leader,
  members,
  specialists,
  withExamples,
  tools,
  type Member,
} from "./agentData";

export function Avatar({
  person,
  size = 32,
}: {
  person: Member;
  size?: number;
}) {
  const i = members.findIndex((m) => m.id === person.id);
  const Icon =
    [Bot, SearchCheck, Wrench, ScanEye, MonitorCheck, Boxes, BookOpen][i] ??
    Bot;
  return (
    <span
      className={"ag-avatar ag-color-" + i}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.57)} strokeWidth={1.8} />
    </span>
  );
}

export function AgentProfile({
  teamName,
  person,
  people,
  save,
  close,
}: {
  teamName: string;
  person?: Member;
  people: Member[];
  save: (p: Member) => void;
  close: () => void;
}) {
  const [p, set] = useState<Member>(
    () =>
      person ?? {
        id: crypto.randomUUID(),
        name: "",
        goal: "",
        host: 0,
        tool: tools[0],
        skills: "",
        memory: "",
        team: false,
      },
  );
  const reserved = /[@＠]|^(all\b|everyone\b|所有人)/i.test(p.name.trim());
  const duplicate = people.some(
    (m) =>
      m.id !== p.id && m.name.toLowerCase() === p.name.trim().toLowerCase(),
  );
  const fixed = p.id === leader;
  return (
    <AgentPage title={person ? "Agent 设置" : "新建 Agent"} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!reserved && !duplicate && p.name.trim() && p.goal.trim())
            save({ ...p, name: p.name.trim(), goal: p.goal.trim() });
        }}
      >
        <label>
          名称
          <input
            className="app-input"
            maxLength={24}
            required
            value={p.name}
            onChange={(e) => set({ ...p, name: e.target.value })}
            placeholder="例如，版本发布助手"
          />
        </label>
        {reserved && (
          <p role="alert">
            为避免群聊点名混淆，名称不能包含 @ 或使用全员称呼。
          </p>
        )}
        {duplicate && <p role="alert">已有同名 Agent，请换一个名称。</p>}
        <label>
          职责
          <textarea
            required
            rows={2}
            maxLength={220}
            placeholder="描述它负责的工作及交付物"
            value={p.goal}
            onChange={(e) => set({ ...p, goal: e.target.value })}
          />
        </label>
        <div className="line wrap">
          <div className="grow">
            运行机器
            <ThemedSelect
              className="app-input w-full"
              aria-label="运行机器"
              value={String(p.host)}
              onChange={(e) => set({ ...p, host: Number(e.target.value) })}
            >
              {hosts.map((host, i) => (
                <option key={i} value={i}>
                  {host}
                </option>
              ))}
            </ThemedSelect>
          </div>
          <div className="grow">
            执行工具
            <ThemedSelect
              className="app-input w-full"
              aria-label="执行工具"
              value={p.tool}
              onChange={(e) => set({ ...p, tool: e.target.value })}
            >
              {tools.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </ThemedSelect>
          </div>
        </div>
        {!available(p) && (
          <p role="status">设备离线。可保存配置，恢复连接前无法接单。</p>
        )}
        {person && (
          <small>配置只影响新任务，已派发的任务仍在原机器执行。</small>
        )}
        <label>
          技能
          <input
            className="app-input"
            value={p.skills}
            onChange={(e) => set({ ...p, skills: e.target.value })}
            placeholder="用顿号分隔，例如，代码审查、测试"
          />
        </label>
        <label>
          长期记忆
          <textarea
            rows={2}
            placeholder="希望它在不同会话中记住的工作习惯"
            value={p.memory}
            onChange={(e) => set({ ...p, memory: e.target.value })}
          />
        </label>
        {!fixed && people.some((m) => m.team) && (
          <label className="ag-check">
            <input
              type="checkbox"
              checked={p.team}
              onChange={(e) => set({ ...p, team: e.target.checked })}
            />
            加入 {teamName}
          </label>
        )}
        <div className="line">
          <span className="grow" />
          <button
            type="button"
            className="app-button-secondary"
            onClick={close}
          >
            取消
          </button>
          <button
            disabled={reserved || duplicate || !p.name.trim() || !p.goal.trim()}
            className="app-button-primary"
          >
            {person ? "保存设置" : "创建 Agent"}
          </button>
        </div>
      </form>
    </AgentPage>
  );
}

export function TeamPage({
  teamName,
  people,
  save,
  close,
}: {
  people: Member[];
  teamName: string;
  save: (members: Member[], name: string) => void;
  close: () => void;
}) {
  const [name, rename] = useState(teamName);
  const [list, set] = useState(() =>
    people.map((m) => (m.id === leader ? { ...m, team: true } : m)),
  );
  return (
    <AgentPage title="小队设置" close={close}>
      <label>
        小队名称
        <input
          className="app-input"
          value={name}
          maxLength={30}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <p>
        {people.find((m) => m.id === leader)?.name}{" "}
        负责协调。移出成员会保留已有任务和会话。
      </p>
      <h2>成员与机器</h2>
      {list.map((m) => (
        <button
          key={m.id}
          disabled={m.id === leader}
          className="ag-choice line"
          aria-pressed={m.team}
          onClick={() =>
            set(list.map((r) => (r.id === m.id ? { ...r, team: !r.team } : r)))
          }
        >
          <Avatar person={m} />
          <span className="grow">
            <b>{m.name}</b>
            <small>
              {hosts[m.host]} · {m.tool}
            </small>
          </span>
          {m.id === leader ? (
            <span className="line">
              <Users size={15} />
              负责人
            </span>
          ) : m.team ? (
            <Check size={18} />
          ) : (
            <span>加入</span>
          )}
        </button>
      ))}
      {specialists.some((t) => !list.some((m) => m.id === t.id)) && (
        <>
          <h2>按需添加</h2>
          {specialists
            .filter((t) => !list.some((m) => m.id === t.id))
            .map((t) => (
              <button
                key={t.id}
                className="ag-choice line"
                onClick={() => set(withExamples(list, [t]))}
              >
                <Avatar person={t} />
                <span className="grow">
                  <b>{t.name}</b>
                  <small>{t.goal}</small>
                </span>
                添加
              </button>
            ))}
        </>
      )}
      <button
        className="app-button-primary"
        disabled={!name.trim()}
        onClick={() => save(list, name.trim())}
      >
        保存成员
      </button>
    </AgentPage>
  );
}
