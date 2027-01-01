import { useState, useSyncExternalStore } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  CircleDashed,
  Plus,
  MessagesSquare,
  Search,
  Users,
  X,
} from "lucide-react";
import { isStart } from "./model";
import {
  available,
  hosts,
  leader,
  type Member,
  type Ticket,
  type Assignment,
  progress,
} from "./agentData";
import { Avatar } from "./AgentProfile";
import {
  flowIds,
  previewTasks,
  subscribe,
  getVersion,
} from "./automationPreview";
import type { Room } from "./groupData";
import { AgentPage } from "./AgentPage";
import type { Mode, Props } from "./AgentWorkspace";
export function Directory({
  teamName,
  rooms,
  active,
  enter,
  people,
  person,
  select,
  mode,
  close,
  need,
}: {
  teamName: string;
  rooms: Room[];
  active?: string;
  enter: (r?: Room) => void;
  people: Member[];
  person: Member;
  select: (id: string) => void;
  mode: (v: Mode) => void;
  close: () => void;
  need: number;
}) {
  const [adding, toggle] = useState(false);
  const [query, search] = useState("");
  const showTeam = (teamName + " 自动化任务小队")
    .toLowerCase()
    .includes(query.trim().toLowerCase());
  const matches = rooms.filter((r) =>
    r.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const shown = people.filter((p) =>
    (p.name + p.goal + p.tool + hosts[p.host])
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <nav className="ag-nav" aria-label="Agent 列表">
      <div className="ag-bar line">
        <h1 className="grow">Agent</h1>
        <button
          title="新建 Agent 或群聊"
          aria-label="新建 Agent 或群聊"
          aria-expanded={adding}
          className="app-button-ghost"
          onClick={() => toggle(!adding)}
        >
          {adding ? <X size={17} /> : <Plus size={18} />}
        </button>
        <button
          className="ag-close app-button-ghost"
          title="关闭列表"
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      {adding && (
        <div className="ag-create">
          <button
            className="line"
            onClick={() => {
              toggle(false);
              search("");
              mode("add");
            }}
          >
            <Bot size={16} />
            新建 Agent
          </button>
          <button
            className="line"
            onClick={() => {
              toggle(false);
              search("");
              enter();
            }}
          >
            <MessagesSquare size={16} />
            新建群聊
          </button>
        </div>
      )}
      {(people.length > 1 || rooms.length > 0) && (
        <div className="line search">
          <Search size={14} />
          <input
            placeholder={
              rooms.length ? "搜索群聊、成员或机器" : "搜索成员或机器"
            }
            aria-label="搜索成员或机器"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query && (
            <button aria-label="清空搜索" onClick={() => search("")}>
              <X size={14} />
            </button>
          )}
        </div>
      )}
      {rooms.length > 0 && !adding && (
        <div className="line ag-group">
          <span className="grow">群聊 · {matches.length}</span>
          <button
            className="app-button-ghost"
            title="新建群聊"
            aria-label="新建群聊"
            onClick={() => {
              search("");
              enter();
            }}
          >
            <Plus size={16} />
          </button>
        </div>
      )}
      {matches.map((r) => (
        <button
          className="line ag-member gc-nav"
          key={r.id}
          aria-current={active === r.id ? "page" : undefined}
          onClick={() => {
            search("");
            enter(r);
          }}
        >
          <MessagesSquare size={16} />
          <span className="grow">
            <b>{r.name}</b>
          </span>
          <small>{r.ids.length}</small>
        </button>
      ))}
      {showTeam && (
        <button
          className="line ag-member ag-team-entry"
          aria-current={active === "team" ? "page" : undefined}
          title="查看小队"
          onClick={() => mode("team")}
        >
          <Users size={16} />
          <span className="grow">
            <b>{teamName}</b>
            <small>自动化任务小队</small>
          </span>
          <small>{people.filter((p) => p.team).length} 人</small>
          <ChevronRight size={14} />
        </button>
      )}
      {shown.length > 0 && (people.length > 1 || rooms.length > 0) && (
        <div className="line ag-group">
          {query.trim() ? "匹配的 Agent" : "全部 Agent"} · {shown.length}
        </div>
      )}
      {shown.map((p) => (
        <button
          key={p.id}
          aria-current={
            active === undefined && person.id === p.id ? "page" : undefined
          }
          className="ag-member line"
          onClick={() => {
            select(p.id);
            search("");
          }}
        >
          <Avatar person={p} />
          <span className="grow">
            <b>{p.name}</b>
            <small>
              {hosts[p.host].split(" · ")[0]} · {p.tool}
            </small>
          </span>
          {p.id === leader && need > 0 ? (
            <span className="ag-badge">{need}</span>
          ) : (
            <span
              title={available(p) ? "在线" : "离线"}
              className={"ag-light " + (available(p) ? "" : "off")}
            />
          )}
        </button>
      ))}
      {!shown.length && !matches.length && !showTeam && (
        <p className="ag-empty">没有匹配结果</p>
      )}
      {!adding && people.length > 1 && (
        <button
          title="新建 Agent"
          className="ag-add line"
          onClick={() => mode("add")}
        >
          <Plus size={15} />
          新建 Agent
        </button>
      )}
    </nav>
  );
}

export function Plans({
  flows,
  openFlow,
  automation,
  close,
}: Pick<Props, "flows" | "openFlow" | "automation"> & { close: () => void }) {
  useSyncExternalStore(subscribe, getVersion);
  const tasks = previewTasks();
  return (
    <AgentPage title="AIWorker · 关联自动化" close={close}>
      <p>选择工作流查看触发步骤，启停与设备分配在自动化任务中管理。</p>
      {flows.map((f, i) => {
        const task = tasks.find((t) => flowIds.get(t.id) === i);
        const trigger = f.nodes.find(isStart);
        return (
          <button
            key={i}
            className="line ag-choice"
            onClick={() => openFlow(i, trigger?.id)}
          >
            <CalendarClock size={16} />
            <span className="grow">
              <b>{f.name}</b>
              <small>
                {trigger?.kind === "manual"
                  ? "手动触发"
                  : trigger?.value || "未设置"}
              </small>
            </span>
            <small>
              {!task
                ? "未关联"
                : task.needs_assignment
                  ? "待分配设备"
                  : task.status === "active"
                    ? "启用"
                    : "暂停"}
            </small>
            <ChevronRight size={14} />
          </button>
        );
      })}
      <button className="app-button-secondary" onClick={automation}>
        管理自动化任务
        <ArrowUpRight size={15} />
      </button>
    </AgentPage>
  );
}

export function WorkRow({
  item: t,
  open,
  owner,
}: {
  item: Ticket;
  open: () => void;
  owner: Member;
}) {
  return (
    <button className="ag-work line" onClick={open}>
      {t.blocked ? (
        <CircleAlert size={17} className="ag-warn" />
      ) : t.lane === 3 ? (
        <CheckCircle2 size={16} />
      ) : (
        <CircleDashed size={16} className="ag-blue" />
      )}
      <span className="grow">
        <b>{t.title}</b>
        <small>
          #{t.id} {t.platform} · {t.activity}
        </small>
      </span>
      {t.blocked ? (
        <span className="ag-action line">
          {t.id === 1416 ? "核对回执" : "补充信息"}
          <ArrowRight size={14} />
        </span>
      ) : (
        <span className="ag-owner line">
          <Avatar person={owner} size={22} />
          {owner.name}
        </span>
      )}
      {!t.blocked && <ChevronRight size={14} />}
    </button>
  );
}

export function AssignmentRow({
  job: j,
  people,
  open,
}: {
  job: Assignment;
  people: Member[];
  open: () => void;
}) {
  const first = j.participants[0];
  const actor = people.find((p) => p.id === first.member)!;
  return (
    <button className="line ag-work" onClick={open}>
      <Avatar person={actor} size={25} />
      <span className="grow">
        <b>{j.title}</b>
        <small>
          {j.participants
            .map(
              (p) =>
                people.find((m) => m.id === p.member)?.name +
                " · " +
                hosts[p.host].split(" · ")[0],
            )
            .join("　+　")}
        </small>
      </span>
      <small>
        {j.done
          ? "已验收"
          : progress(j) + "/" + j.participants.length + " 份结果"}
      </small>
      <ChevronRight size={14} />
    </button>
  );
}
