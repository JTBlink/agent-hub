// Review question: can a single Bot directory serve chats and team operations without mixing membership?
import { useState, useEffect } from "react";
import { Directory } from "./Directory";
import { TeamPages } from "./TeamPages";
import {
  Search,
  Plus,
  PanelLeft,
  Moon,
  Sun,
  Settings2,
  Type,
  Clock3,
  ArrowLeft,
  FolderOpen,
  GitBranch,
  ListChecks,
  Monitor,
} from "lucide-react";
import { applyTextSize } from "../../../src/lib/textScale";
import { ChatView } from "./ChatView";
import { IconButton, Select, PeoplePick, AgentForm } from "./parts";
import {
  coco,
  chats,
  defaults,
  roster,
  examples,
  clock,
  type Job,
  type Chat,
  type Person,
  type Room,
} from "./model";
import "../../../src/index.css";
import "./style.css";

export function Demo() {
  const [people, setPeople] = useState([coco]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [team, rename] = useState(defaults.team);
  const [threads, store] = useState(chats);
  const [current, pick] = useState("report");
  const [jobs, record] = useState(examples);
  const [page, go] = useState(location.hash === "#team" ? "team" : "chat");
  const [prev, origin] = useState("chat");
  const [jobId, jobPick] = useState(1416);
  const [status, filter] = useState(-1);
  const [visible, side] = useState(window.innerWidth > 770);
  const [details, info] = useState(false);
  const [dark, theme] = useState(true),
    [large, scale] = useState(false);
  const [menu, toggle] = useState(false),
    [history, expand] = useState(true);
  const [query, search] = useState("");
  const [name, title] = useState(""),
    [ids, choose] = useState<string[]>([]),
    [editing, edit] = useState<Person>(coco);
  const [target, assignTo] = useState("coco");
  const [note, write] = useState("");
  const [plan, inspect] = useState(-1);
  const [roomEdit, changing] = useState(false);
  const [suggested, suggest] = useState<Person>();
  const chat = threads.find((c) => c.id === current)!,
    room = rooms.find((r) => r.id === chat.owner);
  const person = people.find((p) => p.id === chat.owner) ?? people[0];
  const teamMembers = people.filter((p) => p.team);
  const job = jobs.find((j) => j.id === jobId)!;
  const match = (name: string) =>
    name.toLowerCase().includes(query.trim().toLowerCase());
  const showTeam = match(team + " 自动化小队");
  const shown = people.filter((p) => match(p.name + p.host + p.role)),
    groups = rooms.filter((r) => match(r.name));
  const recent = threads.filter(
    (c) => c.lines.length && match(c.title + c.project),
  );

  useEffect(() => {
    const fit = () => {
      if (window.innerWidth < 1130) info(false);
      if (window.innerWidth < 770) side(false);
    };
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  function show(screen: string) {
    toggle(false);
    search("");
    go(screen);
    if (window.innerWidth < 770) side(false);
    if (window.innerWidth < 1130) info(false);
  }
  function update(patch: Partial<Chat>) {
    store((rows) => {
      const next = { ...chat, ...patch };
      return patch.lines
        ? [next, ...rows.filter((c) => c.id !== chat.id)]
        : rows.map((c) => (c.id === chat.id ? next : c));
    });
  }
  function start(owner = chat.owner, draft = "", job?: Job) {
    const id = crypto.randomUUID();
    store((rows) => [
      {
        id,
        owner,
        draft,
        title: job?.name ?? "新会话",
        openedAt: Date.now(),
        project: job?.project ?? "",
        lines: job
          ? [
              {
                body: job.notes.at(-1) ?? "任务已经登记。",
                at: clock(),
                from: owner,
                name: people.find((p) => p.id === owner)?.name,
                job: job.id,
              },
            ]
          : [],
      },
      ...rows,
    ]);
    pick(id);
    show("chat");
  }
  function open(owner: string) {
    const last = threads.find((c) => c.owner === owner);
    if (last) {
      pick(last.id);
      show("chat");
    } else start(owner);
  }
  function task(j: Job) {
    origin(page === "chat" ? "chat" : "team");
    jobPick(j.id);
    write("");
    show("task");
  }
  function assign(text = "") {
    title(text);
    assignTo(person.team ? person.id : "coco");
    origin(page);
    show("assign");
  }
  function change(j: Job) {
    record((rows) => rows.map((r) => (r.id === j.id ? j : r)));
    write("");
  }
  function fresh(): Person {
    return {
      ...coco,
      id: crypto.randomUUID(),
      name: "",
      role: "",
      team: false,
      projects: [],
      memory: "",
      notes: {},
      skills: "",
    };
  }
  function member(p?: Person) {
    edit(p ?? fresh());
    origin(page === "agent" ? "chat" : page);
    show("agent");
  }
  function group(existing?: Room) {
    changing(!!existing);
    title(existing?.name ?? "");
    choose(existing?.ids ?? [person.id]);
    suggest(undefined);
    origin(page === "group" ? "chat" : page);
    show("group");
  }
  function manage() {
    choose(teamMembers.map((p) => p.id));
    title(team);
    show("roster");
  }
  const groupPeople = suggested ? [...people, suggested] : people;
  const groupName =
    name.trim() ||
    ids.map((id) => groupPeople.find((m) => m.id === id)?.name).join(" · ");
  const pageTitle: Record<string, string> = {
    agent: "成员资料",
    group: roomEdit ? "群聊设置" : "新建群聊",
    team: "小队工作台",
    roster: "小队设置",
    task: "任务详情",
    assign: "分派任务",
    plans: "自动化任务",
  };
  const back = () => show(["plans", "roster"].includes(page) ? "team" : prev);
  function teamPage() {
    filter(-1);
    show("team");
  }
  return (
    <div className="demo">
      <div className="chrome line">
        <span className="traffic">● ● ●</span>
        <b>AgentHub</b>
        <IconButton title="切换侧栏" onClick={() => side(!visible)}>
          <PanelLeft />
        </IconButton>
        <div className="caption">
          Bot {" / "}
          {page === "chat" ? (room?.name ?? person.name) : pageTitle[page]}
        </div>
        <span className="grow" />
        <IconButton
          title="切换字号"
          onClick={() => {
            applyTextSize(large ? "default" : "large");
            scale(!large);
          }}
        >
          <Type />
        </IconButton>
        <IconButton
          title="切换主题"
          onClick={() => {
            document.documentElement.classList.toggle("dark");
            theme(!dark);
          }}
        >
          {dark ? <Sun /> : <Moon />}
        </IconButton>
      </div>
      <div className="shell">
        <aside className="rail workbench-activity-bar">
          <FolderOpen />
          <Search />
          <GitBranch />
          <ListChecks />
          <IconButton title="自动化任务" onClick={() => show("plans")}>
            <Clock3 />
          </IconButton>
          <span className="grow" />
          <Settings2 />
        </aside>
        {visible && (
          <>
            <button
              className="shade"
              aria-label="关闭目录"
              onClick={() => side(false)}
            />
            <Directory
              {...{
                menu,
                query,
                history,
                shown,
                showTeam,
                groups,
                recent,
                teamMembers,
                jobs,
                chat,
                page,
                team,
                current,
                member,
                group,
                show,
                open,
                start,
                teamPage,
                task,
                manage,
                assign,
                search,
                toggle,
                pick,
                expand,
              }}
            />
          </>
        )}
        {page === "chat" ? (
          <ChatView
            key={chat.id}
            chats={threads.filter((row) => row.owner === chat.owner)}
            select={pick}
            openMember={open}
            chat={chat}
            room={room}
            person={person}
            people={people}
            jobs={jobs}
            team={team}
            update={update}
            newChat={(text) => start(chat.owner, text)}
            openJob={task}
            teamPage={teamPage}
            settings={() => (room ? group(room) : member(person))}
            assign={assign}
            replyMode={(replyTo) =>
              setRooms((rows) =>
                rows.map((r) => (r.id === room?.id ? { ...r, replyTo } : r)),
              )
            }
            details={details}
            toggle={() => info(!details)}
          />
        ) : (
          <section className="main">
            <header className="bar line">
              <IconButton
                title="返回"
                onClick={page === "team" ? () => show("chat") : back}
              >
                <ArrowLeft />
              </IconButton>
              <h1 className="grow">{pageTitle[page]}</h1>
              {page === "team" && (
                <>
                  <IconButton title="小队设置" onClick={manage}>
                    <Settings2 />
                  </IconButton>
                  <button
                    className="app-button-primary"
                    onClick={() => assign()}
                  >
                    <Plus size={15} />
                    分派任务
                  </button>
                </>
              )}
            </header>
            <div className="scroll">
              <div className="column formbody">
                {page === "agent" && (
                  <AgentForm
                    person={editing}
                    people={people}
                    cancel={back}
                    save={(p) => {
                      if (people.some((m) => m.id === p.id)) {
                        setPeople(people.map((m) => (m.id === p.id ? p : m)));
                        back();
                      } else {
                        setPeople([...people, p]);
                        start(p.id);
                      }
                    }}
                  />
                )}
                {page === "group" && (
                  <div className="form">
                    <h2>
                      {roomEdit ? "管理群成员" : "邀请需要参与讨论的 Bot"}
                    </h2>
                    <p>
                      新群默认由第一位选中的成员回复，混合群优先选本机成员。加入群聊不会改变小队分工。
                    </p>
                    <label>
                      群聊名称
                      <input
                        className="app-input"
                        placeholder={groupName}
                        value={name}
                        onChange={(e) => title(e.target.value)}
                      />
                    </label>
                    <h3>群成员 · 已选 {ids.length}</h3>
                    <PeoplePick people={groupPeople} ids={ids} set={choose} />
                    {groupPeople.length === 1 && (
                      <div className="soft">
                        <b>再添加一位成员即可建群</b>
                        <p>
                          可以先试用验证员，负责检查回归结果。默认不加入 {team}
                          。
                        </p>
                        <button
                          className="outline-action"
                          onClick={() => {
                            const p = {
                              ...fresh(),
                              name: "验证员",
                              role: "负责回归验证",
                              host: "build-01",
                              projects: ["desktop"],
                            };
                            suggest(p);
                            choose(["coco", p.id]);
                          }}
                        >
                          <Plus size={15} />
                          添加验证员
                        </button>
                      </div>
                    )}
                    <div className="actions">
                      <button onClick={back}>取消</button>
                      <button
                        className="app-button-primary"
                        disabled={
                          ids.length < (roomEdit ? 1 : 2) ||
                          rooms.some(
                            (r) =>
                              r.name === groupName &&
                              (!roomEdit || r.id !== room?.id),
                          )
                        }
                        onClick={() => {
                          if (suggested && ids.includes(suggested.id))
                            setPeople(groupPeople);
                          const r = roster(
                            groupName,
                            ids,
                            roomEdit ? room : undefined,
                          );
                          if (!roomEdit)
                            r.replyTo =
                              ids.find((id) =>
                                groupPeople.some(
                                  (m) => m.id === id && m.host === "本机",
                                ),
                              ) ?? r.replyTo;
                          setRooms(
                            roomEdit
                              ? rooms.map((g) => (g.id === r.id ? r : g))
                              : [...rooms, r],
                          );
                          if (roomEdit) show("chat");
                          else start(r.id);
                        }}
                      >
                        {roomEdit ? "保存" : "创建群聊"}
                      </button>
                    </div>
                  </div>
                )}
                {page === "roster" && (
                  <div className="form">
                    <h2>小队分工</h2>
                    <label>
                      小队名称
                      <input
                        className="app-input"
                        value={name}
                        onChange={(e) => title(e.target.value)}
                      />
                    </label>
                    <h3>成员 · {ids.length}</h3>
                    <PeoplePick lead people={people} ids={ids} set={choose} />
                    <p>队长负责接单和验收。调整小队名单不会创建或更改群聊。</p>
                    <div className="actions">
                      <button onClick={() => member()}>新建 Bot</button>
                      <button
                        className="app-button-primary"
                        disabled={!name.trim()}
                        onClick={() => {
                          rename(name.trim());
                          setPeople(
                            people.map((p) => ({
                              ...p,
                              team: ids.includes(p.id),
                            })),
                          );
                          teamPage();
                        }}
                      >
                        保存
                      </button>
                    </div>
                  </div>
                )}
                <TeamPages
                  {...{
                    page,
                    team,
                    people,
                    jobs,
                    job,
                    plan,
                    status,
                    note,
                    write,
                    task,
                    change,
                    manage,
                    open,
                    show,
                    inspect,
                    start,
                    filter,
                    teamPage,
                  }}
                />
                {page === "assign" && (
                  <div className="form">
                    <h2>分派给 {team}</h2>
                    <label>
                      任务内容
                      <textarea
                        rows={4}
                        value={name}
                        onChange={(e) => title(e.target.value)}
                      />
                    </label>
                    <label>
                      执行成员
                      <Select
                        label="执行成员"
                        value={target}
                        set={assignTo}
                        options={teamMembers.map((p) => [
                          p.id,
                          p.name + " · " + p.host,
                        ])}
                      />
                    </label>
                    <div className="actions">
                      <button onClick={back}>取消</button>
                      <button
                        disabled={!name.trim()}
                        className="app-button-primary"
                        onClick={() => {
                          const j = {
                            id: Math.max(...jobs.map((a) => a.id)) + 1,
                            name: name.trim(),
                            owner: target,
                            project: chat.project || "普通聊天",
                            stage: 0,
                            notes: [],
                            source: "手动分派",
                          };
                          record([j, ...jobs]);
                          if (prev === "chat")
                            update({
                              lines: [
                                ...chat.lines,
                                {
                                  from: "coco",
                                  name: people[0].name,
                                  at: clock(),
                                  body: "已加入 " + team + " 的待处理列表。",
                                  job: j.id,
                                },
                              ],
                            });
                          task(j);
                          origin(prev);
                        }}
                      >
                        确认分派
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
      <footer className="line">
        <Monitor size={13} />
        本机 <span className="grow" />
        交互原型 · 模拟数据 · 刷新重置
      </footer>
    </div>
  );
}
