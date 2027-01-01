import { AutomationSquad } from "./AutomationSquad";
import { GroupChat } from "./GroupChat";
import { GroupEditor } from "./GroupPages";
import { useGroups } from "./useGroups";
import { useState } from "react";
import {
  ArrowUpRight,
  Bot,
  Brain,
  Check,
  ChevronRight,
  Clock3,
  Columns3,
  ListTodo,
  MessageSquareText,
  Monitor,
  Plus,
  Settings2,
  Users,
  Workflow,
} from "lucide-react";
import { type Flow, isStart } from "./model";
import { AgentChat } from "./AgentChat";
import { RunPage, AssignPage, TicketPage } from "./AgentActions";
import { AgentProfile, Avatar, TeamPage } from "./AgentProfile";
import {
  available,
  handler,
  hosts,
  leader,
  defaultAgent,
  withExamples,
  visibleTickets,
  type Assignment,
  type Member,
  type Ticket,
} from "./agentData";
import { AssignmentRow, Directory, Plans, WorkRow } from "./AgentDirectory";
import { AgentPage } from "./AgentPage";
import "./agents.css";

export type Props = {
  grouped: boolean;
  groupPage: (active: boolean) => void;
  createFlow: (flow: Flow) => number;
  tickets: Ticket[];
  updateTickets: (t: Ticket[]) => void;
  flows: Flow[];
  openFlow: (i: number, id?: string) => void;
  board: (view: 0 | 1) => void;
  automation: () => void;
  left: boolean;
  chat: boolean;
  showAgents: (v: boolean) => void;
  showChat: (v: boolean) => void;
};
export type Mode =
  | "add-for-group"
  | "group-new"
  | "group-edit"
  | "add"
  | "edit"
  | "team"
  | "team-settings"
  | "simulate"
  | "assign"
  | "plans"
  | "all"
  | number
  | null;
export function AgentWorkspace(props: Props) {
  const {
    left,
    chat,
    showAgents,
    showChat,
    tickets,
    updateTickets,
    board,
    openFlow,
    flows,
    automation,
  } = props;
  const [teamName, renameTeam] = useState("AutoTeam");
  const [plan, planFor] = useState(0);
  const [people, setPeople] = useState([defaultAgent]);
  const [examples, loaded] = useState(false);
  function loadExamples() {
    setPeople(withExamples(people));
    loaded(true);
    select(leader);
  }
  const [id, pick] = useState(leader);
  const [mode, changePage] = useState<Mode>(null);
  const [origin, returnTo] = useState<Mode>(null);
  function set(next: Mode) {
    returnTo(
      mode === "team" && next !== "team" && next !== null
        ? "team"
        : mode === "simulate" && typeof next === "number"
          ? "team"
          : mode === "all" && typeof next === "number"
            ? "all"
            : null,
    );
    changePage(next);
    if (window.innerWidth < 880) showAgents(false);
    if (window.innerWidth < 1120) showChat(false);
  }
  const [draft, write] = useState("");
  const [jobs, record] = useState<Assignment[]>([]);
  const rooms = useGroups(props, jobs, record, set);
  const person = people.find((p) => p.id === id)!;
  const lead = id === leader;
  const current = visibleTickets(id, tickets).filter(
    (t) => examples || t.sourceRoom,
  );
  const need = current.filter((t) => t.blocked);
  const active = current.filter((t) => !t.blocked && t.lane < 3);
  const assigned = jobs.filter(
    (j) => lead || j.participants.some((p) => p.member === id),
  );
  const ticket = tickets.find((t) => t.id === mode);
  const close = () => set(origin);
  function select(next: string) {
    pick(next);
    if (props.grouped) props.groupPage(false);
    set(null);
    showChat(true);
  }
  function save(p: Member) {
    setPeople(
      mode !== "edit"
        ? [...people, p]
        : people.map((m) => (m.id === p.id ? p : m)),
    );
    if (mode === "add-for-group") set("group-new");
    else select(p.id);
  }
  function assign(text: string) {
    write(text);
    set("assign");
  }
  function row(t: Ticket) {
    return (
      <WorkRow
        key={t.id}
        item={t}
        open={() => set(t.id)}
        owner={people.find((m) => m.id === handler(t))!}
      />
    );
  }
  function jobRow(j: Assignment) {
    const index = jobs.indexOf(j);
    return (
      <AssignmentRow
        key={index}
        job={j}
        people={people}
        open={() => set(-1 - index)}
      />
    );
  }
  const job =
    typeof mode === "number" && mode < 0 ? jobs[-mode - 1] : undefined;
  const running = assigned.filter((j) => !j.done);
  const total = current.length + assigned.length;
  const team = people.filter((m) => m.team);
  return (
    <>
      {left && (
        <>
          <Directory
            teamName={teamName}
            rooms={rooms.list}
            active={
              mode === "team" || origin === "team"
                ? "team"
                : props.grouped
                  ? (rooms.current?.id ?? "")
                  : undefined
            }
            enter={rooms.enter}
            openTeam={() => {
              if (props.grouped) props.groupPage(false);
              set("team");
            }}
            home={(member) => {
              select(member);
              showChat(false);
            }}
            showGroups={() => {
              set(null);
              props.groupPage(true);
              showChat(false);
            }}
            people={people}
            person={person}
            mode={set}
            select={select}
            need={examples ? tickets.filter((t) => t.blocked).length : 0}
            close={() => showAgents(false)}
          />
        </>
      )}
      {mode === "group-new" && people.length < 2 && (
        <AgentPage title="新建群聊" close={close}>
          <h2>先添加一位协作成员</h2>
          <p>当前只有 {person.name}。创建第二位 Agent 后，就可以选人建群。</p>
          <div className="line wrap">
            <button
              className="app-button-primary"
              onClick={() => set("add-for-group")}
            >
              新建 Agent
            </button>
            <button
              className="app-button-secondary"
              onClick={() => {
                loadExamples();
                set("group-new");
              }}
            >
              载入协作示例
            </button>
          </div>
        </AgentPage>
      )}
      {((mode === "group-new" && people.length >= 2) ||
        mode === "group-edit") && (
        <GroupEditor
          room={mode === "group-edit" ? rooms.current : undefined}
          rooms={rooms.list}
          people={people}
          close={close}
          save={rooms.save}
        />
      )}
      {mode === null &&
        (props.grouped ? (
          rooms.current ? (
            <GroupChat
              key={rooms.current.id}
              room={rooms.current}
              people={people}
              tickets={tickets}
              details={chat}
              showDetails={showChat}
              change={rooms.change}
              settings={() => set("group-edit")}
              create={rooms.create}
              open={rooms.open}
            />
          ) : (
            <main className="gc-empty">
              <MessageSquareText size={32} />
              <h1>需要一起讨论时再建群</h1>
              <p>选择两位或更多 Agent。默认只有被 @ 的成员会回复。</p>
              <button
                className="app-button-primary"
                onClick={() => rooms.enter()}
              >
                <Plus size={16} />
                新建群聊
              </button>
              <button
                className="app-button-ghost"
                onClick={() => props.groupPage(false)}
              >
                返回 Agent 主页
              </button>
            </main>
          )
        ) : (
          <main hidden={chat} className="ag-home" aria-label="Agent 主页">
            <div className="ag-scroll" key={id}>
              <header className="ag-title">
                <div className="line">
                  <Avatar person={person} size={54} />
                  <div className="grow">
                    <div className="line wrap">
                      <h1>{person.name}</h1>
                      {lead && <span className="ag-muted">协调助手</span>}
                      <span className="ag-state line">
                        <span
                          className={
                            "ag-light " + (available(person) ? "" : "off")
                          }
                        />
                        {available(person) ? "在线" : "离线"}
                      </span>
                    </div>
                    <p>{person.goal}</p>
                  </div>
                  <button
                    className="app-button-ghost"
                    title="Agent 设置"
                    onClick={() => set("edit")}
                  >
                    <Settings2 size={17} />
                  </button>
                  <button
                    className="app-button-primary"
                    onClick={() => assign("")}
                  >
                    <Plus size={16} />
                    分派任务
                  </button>
                </div>
                <div className="ag-details line wrap">
                  <span className="line">
                    <Monitor size={14} />
                    {hosts[person.host]}
                  </span>
                  <span className="line">
                    <Bot size={15} />
                    {person.tool}
                  </span>
                  <button className="line" onClick={() => set("edit")}>
                    <Brain size={14} />
                    技能与记忆
                  </button>
                  {!chat && (
                    <button
                      className="line ag-blue"
                      onClick={() => showChat(true)}
                    >
                      <MessageSquareText size={14} />
                      对话
                    </button>
                  )}
                </div>
              </header>
              {person.team && (
                <button className="ag-team line" onClick={() => set("team")}>
                  <Users size={16} />
                  {teamName}
                  <span className="ag-muted">{lead ? "队长" : "成员"}</span>
                  <span className="grow" />
                  <span className="ag-stack">
                    {team.slice(0, 6).map((m) => (
                      <Avatar key={m.id} person={m} size={25} />
                    ))}
                  </span>
                  {team.length} 位成员
                  <ChevronRight size={14} />
                </button>
              )}
              {!total && (
                <section className="ag-start">
                  <h2>从一件事开始</h2>
                  <button className="line ag-work" onClick={() => assign("")}>
                    <ListTodo size={17} />
                    <span className="grow">交给 {person.name} 一个任务</span>
                    <ChevronRight size={15} />
                  </button>
                  {lead && (
                    <button className="line ag-work" onClick={() => board(1)}>
                      <Workflow size={17} />
                      <span className="grow">查看 AIWorker 工作流</span>
                      <ChevronRight size={15} />
                    </button>
                  )}
                  {!examples && lead && (
                    <button className="line ag-work" onClick={loadExamples}>
                      <Users size={17} />
                      <span className="grow">
                        载入协作示例<small>体验修复、验证和工单跟进</small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  )}
                </section>
              )}
              {total > 0 && (
                <>
                  <section>
                    <div className="ag-caption line">
                      <h2>需要我处理</h2>
                      <span className="ag-badge">{need.length}</span>
                      <span className="grow" />
                      {lead && (
                        <button className="line" onClick={() => board(0)}>
                          <Columns3 size={14} />
                          工单看板
                          <ArrowUpRight size={13} />
                        </button>
                      )}
                    </div>
                    {need.length ? (
                      <div className="ag-rows ag-attention">
                        {need.map(row)}
                      </div>
                    ) : (
                      <p className="line ag-empty">
                        <Check size={15} />
                        暂无待处理事项
                      </p>
                    )}
                  </section>
                  <section>
                    <div className="ag-caption line">
                      <h2>进行中</h2>
                      <span>{active.length + running.length}</span>
                      <span className="grow" />
                      <button className="line" onClick={() => set("all")}>
                        全部任务 · {total}
                        <ChevronRight size={14} />
                      </button>
                    </div>
                    <div className="ag-rows">
                      {running.map(jobRow)}
                      {active.map(row)}
                    </div>
                    {!active.length && !running.length && (
                      <p className="ag-empty">暂无进行中的任务</p>
                    )}
                  </section>
                </>
              )}
              {lead && examples && (
                <section>
                  <div className="ag-caption line">
                    <h2>自动化</h2>
                    <span>{flows.length}</span>
                    <span className="grow" />
                    <button className="line" onClick={automation}>
                      自动化任务
                      <ArrowUpRight size={13} />
                    </button>
                  </div>
                  <div className="ag-rows">
                    {flows.map((f, i) => (
                      <button
                        key={i}
                        className="ag-work line"
                        onClick={() => openFlow(i)}
                      >
                        <Workflow size={15} />
                        <b className="grow">{f.name}</b>
                        <small>{f.nodes.find(isStart)?.value}</small>
                        <ChevronRight size={14} />
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
            {lead && (
              <div className="ag-shortcuts line">
                {!examples && !!total && (
                  <button onClick={loadExamples} className="line">
                    <Users size={15} />
                    载入协作示例
                  </button>
                )}
                <button onClick={() => set("plans")} className="line">
                  <Clock3 size={15} />
                  触发计划
                </button>
                <button className="line" onClick={() => board(1)}>
                  <Workflow size={15} />
                  协作流程
                </button>
              </div>
            )}
          </main>
        ))}
      <div
        hidden={!chat || props.grouped || mode !== null}
        className="ag-chat-wrap"
      >
        <AgentChat
          people={people}
          select={select}
          example={
            lead &&
            team.some((m) => m.id === "win") &&
            team.some((m) => m.id === "fix")
              ? "让 " +
                people.find((m) => m.id === "win")!.name +
                "和" +
                people.find((m) => m.id === "fix")!.name +
                "并行核验 R7"
              : undefined
          }
          person={person}
          items={current}
          open={set}
          close={() => showChat(false)}
          assign={assign}
          settings={() => set("edit")}
        />
      </div>
      {(mode === "add" || mode === "add-for-group" || mode === "edit") && (
        <AgentProfile
          teamName={teamName}
          person={mode === "edit" ? person : undefined}
          people={people}
          save={save}
          close={close}
        />
      )}
      {mode === "team" && (
        <AutomationSquad
          name={teamName}
          team={team}
          flows={flows}
          jobs={jobs}
          settings={() => set("team-settings")}
          simulate={(i) => {
            planFor(i);
            set("simulate");
          }}
          openJob={(j) => set(-1 - jobs.indexOf(j))}
          openFlow={(i) => openFlow(i)}
          automation={automation}
          close={close}
        />
      )}
      {mode === "team-settings" && (
        <TeamPage
          teamName={teamName}
          people={people}
          save={(list, name) => {
            setPeople(list);
            renameTeam(name);
            close();
          }}
          close={close}
        />
      )}
      {(mode === "assign" || mode === "simulate") && (
        <AssignPage
          person={
            mode === "simulate" ? team.find((m) => m.id === leader)! : person
          }
          people={people}
          initial={mode === "simulate" ? flows[plan].name : draft}
          plan={mode === "simulate" ? plan + 1 : undefined}

          close={close}
          submit={(a) => {
            record([a, ...jobs]);
            set(-1);
          }}
        />
      )}
      {mode === "plans" && (
        <Plans
          flows={flows}
          close={close}
          openFlow={(...args) => {
            close();
            openFlow(...args);
          }}
          automation={() => {
            close();
            automation();
          }}
        />
      )}
      {mode === "all" && (
        <AgentPage title={person.name + " · 全部任务"} close={close}>
          {assigned.map(jobRow)}
          {current.map(row)}
          {!total && (
            <p className="line">
              <ListTodo size={16} />
              还没有任务
            </p>
          )}
        </AgentPage>
      )}
      {ticket && (
        <TicketPage
          ticket={ticket}
          people={people}
          close={close}
          update={(next) =>
            updateTickets(tickets.map((t) => (t.id === next.id ? next : t)))
          }
          flow={() => {
            set(null);
            if (ticket.step) openFlow(...ticket.step);
          }}
        />
      )}
      {job && (
        <RunPage
          people={people}
          job={job}
          update={(next) => record(jobs.map((j) => (j === job ? next : j)))}
          close={close}
        />
      )}
    </>
  );
}
