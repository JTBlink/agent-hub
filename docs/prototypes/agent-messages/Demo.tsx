// Prototype: one mixed inbox above workspaces. A group owns both the discussion and the assignment roster.
import { MemberManager } from "./MemberManager";
import {
  RequirementDetails,
  Conclusion,
  type Requirement,
  type Kind,
} from "./Conclusion";
import { GroupMembers } from "./GroupMembers";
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
import { IconButton, AgentForm } from "./parts";
import {
  coco,
  demoPeople,
  discussion,
  demoRooms,
  demoChats,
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
  const [people, setPeople] = useState(demoPeople);
  const [rooms, setRooms] = useState<Room[]>(demoRooms);
  const [project, viewWorkspace] = useState<string>();
  const [requirements, file] = useState<Requirement[]>([]);
  const [requirement, inspectRequirement] = useState<Requirement>();
  const [kind, convert] = useState<Kind>("task");
  const [source, summarize] = useState(false);
  const [destination, route] = useState("dev-room");
  const [threads, store] = useState(demoChats);
  const [current, pick] = useState(
    location.hash === "#group" ? "dev" : "report",
  );
  const [jobs, record] = useState(examples);
  const [page, go] = useState(
    location.hash === "#team"
      ? "team"
      : location.hash === "#members"
        ? "members"
        : "chat",
  );
  const [prev, origin] = useState("chat");
  const [jobId, jobPick] = useState(1416);
  const [status, filter] = useState(-1);
  const [visible, side] = useState(window.innerWidth > 770);
  const [details, info] = useState(false);
  const [dark, theme] = useState(true),
    [large, scale] = useState(false);
  const [editing, edit] = useState<Person>(coco);

  const [note, write] = useState("");
  const [plan, inspect] = useState(-1);
  const [roomEdit, changing] = useState<Room | "new">();
  const [prefill, fill] = useState("");
  const chat = threads.find((c) => c.id === current)!,
    room = rooms.find((r) => r.id === chat.owner);
  const person = people.find((p) => p.id === chat.owner) ?? people[0];
  const job = jobs.find((j) => j.id === jobId)!;
  useEffect(() => {
    const fit = () => {
      if (window.innerWidth < 1130) info(false);
      if (window.innerWidth < 770) side(false);
    };
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  function show(screen: string) {
    if (screen === "chat") viewWorkspace(undefined);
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
  function start(owner = chat.owner, draft = "", job?: Job, folder = "") {
    const id = crypto.randomUUID();
    store((rows) => [
      {
        id,
        owner,
        draft,
        title: job?.name ?? "新会话",
        openedAt: Date.now(),
        project: job?.project ?? folder,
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
  function open(owner: string, thread?: string) {
    const last =
      threads.find((c) => c.owner === owner && (!thread || c.id === thread)) ??
      threads.find((c) => c.owner === owner);
    if (last) {
      pick(last.id);
      show("chat");
    } else start(owner);
  }
  function workspace(name: string) {
    const related = threads.find(
      (c) => c.project === name && !rooms.some((r) => r.id === c.owner),
    );
    if (related) {
      pick(related.id);
      show("chat");
    } else start("coco", "", undefined, name);
    viewWorkspace(name);
  }
  function task(j: Job) {
    origin(page === "chat" || page === "requirement" ? "chat" : "team");
    jobPick(j.id);
    write("");
    show("task");
  }
  function assign(
    type: Kind = "task",
    fromChat = false,
    initial?: Requirement,
    text = "",
  ) {
    fill(text);
    convert(type);
    summarize(fromChat);
    inspectRequirement(initial);
    route(initial?.roomId ?? room?.id ?? "");
    origin(page === "team" ? "team" : "chat");
    show("assign");
  }
  function post(
    roomId: string,
    message: import("./model").Line,
    originId?: string,
  ) {
    const thread =
      threads.find((th) => th.id === originId) ??
      threads.find((th) => th.owner === roomId);
    if (!thread) return;
    store([
      { ...thread, lines: [...thread.lines, message] },
      ...threads.filter((th) => th.id !== thread.id),
    ]);
    pick(thread.id);
    show("chat");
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
    changing(existing ?? "new");
  }
  function manage() {
    if (page === "members") return;
    origin(page === "team" ? "team" : "chat");
    show("members");
  }

  const pageTitle: Record<string, string> = {
    agent: "成员资料",
    team: "任务",
    members: "成员管理",
    requirement: "需求详情",
    task: "任务详情",
    assign: source
      ? kind === "task"
        ? "群聊转任务"
        : "群聊转需求"
      : "分派任务",
    plans: "自动化任务",
  };
  const back = () =>
    show(
      page === "plans"
        ? "team"
        : page === "members" || page === "requirement"
          ? "chat"
          : prev,
    );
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
          <button
            className="shade"
            aria-label="关闭目录"
            onClick={() => side(false)}
          />
        )}
        <Directory
          {...{
            people,
            rooms,
            threads,
            jobs,
            page,
            chat,
            visible,
            project,
            member,
            group,
            manage,
            show,
            open,
            start,
            teamPage,
            task,
            workspace,
          }}
          select={(id) => {
            pick(id);
            show("chat");
          }}
          assign={() => assign()}
        />
        {page === "chat" ? (
          <ChatView
            key={chat.id + (project ? "-workspace" : "")}
            workspace={!!project}
            chats={threads.filter((row) => row.owner === chat.owner)}
            select={pick}
            openMember={open}
            chat={chat}
            room={room}
            person={person}
            people={people}
            jobs={jobs}
            rooms={rooms}
            requirements={requirements}
            convert={(type) => assign(type, true)}
            requirement={(r) => {
              inspectRequirement(r);
              show("requirement");
            }}
            update={update}
            newChat={(text) => start(chat.owner, text)}
            openJob={task}
            teamPage={teamPage}
            settings={() => (room ? group(room) : member(person))}
            assign={(text) => assign("task", false, undefined, text)}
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
                {page === "members" && (
                  <MemberManager {...{ people, member, open }} />
                )}
                {page === "agent" && (
                  <AgentForm
                    key={editing.id}
                    person={editing}
                    people={people}
                    cancel={back}
                    save={(p) => {
                      if (people.some((m) => m.id === p.id)) {
                        setPeople(people.map((m) => (m.id === p.id ? p : m)));
                        back();
                      } else {
                        setPeople([...people, p]);
                        if (prev === "members") back();
                        else start(p.id);
                      }
                    }}
                  />
                )}
                <TeamPages
                  {...{
                    page,
                    rooms,
                    people,
                    jobs,
                    job,
                    plan,
                    status,
                    note,
                    write,
                    task,
                    change,
                    open,
                    show,
                    inspect,
                    start,
                    filter,
                    teamPage,
                  }}
                />
                {page === "assign" && (
                  <Conclusion
                    kind={kind}
                    chat={chat}
                    room={rooms.find((r) => r.id === destination)}
                    people={people}
                    rooms={rooms}
                    chooseRoom={route}
                    source={source}
                    initial={requirement}
                    prefill={prefill}
                    cancel={back}
                    create={(draft, assignment) => {
                      const thread = source
                        ? chat.id
                        : (requirement?.thread ??
                          threads.find((c) => c.owner === destination)?.id);
                      const base = {
                        ...draft,
                        roomId: destination,
                        thread,
                        discussion: source
                          ? discussion(chat).length
                          : requirement?.discussion,
                      };
                      if (assignment) {
                        const j: Job = {
                          ...base,
                          ...assignment,
                          id: Math.max(...jobs.map((a) => a.id)) + 1,
                          name: draft.title,
                          stage: 0,
                          notes: [],
                          source: requirement
                            ? "需求 #" + requirement.id
                            : source
                              ? "群聊总结"
                              : "手动分派",
                        };
                        record([j, ...jobs]);
                        post(
                          destination,
                          {
                            at: clock(),
                            name: "任务",
                            from: "system",
                            body:
                              "已分派给 " +
                              people.find((p) => p.id === j.owner)?.name +
                              "。",
                            job: j.id,
                          },
                          thread,
                        );
                      } else {
                        const r = {
                          ...base,
                          id: 1001 + requirements.length,
                          thread: chat.id,
                        };
                        file([r, ...requirements]);
                        post(
                          destination,
                          {
                            at: clock(),
                            name: "需求",
                            from: "system",
                            body: "群聊结论已整理为需求。",
                            requirement: r.id,
                          },
                          thread,
                        );
                      }
                    }}
                  />
                )}
                {page === "requirement" && requirement && (
                  <RequirementDetails
                    {...{ requirement, jobs, back, task }}
                    convert={() => assign("task", false, requirement)}
                  />
                )}
              </div>
            </div>
          </section>
        )}
      </div>
      {roomEdit && (
        <GroupMembers
          room={roomEdit === "new" ? undefined : roomEdit}
          rooms={rooms}
          people={people}
          initialId={person.id}
          close={() => changing(undefined)}
          save={(next) => {
            setRooms(
              roomEdit === "new"
                ? [...rooms, next]
                : rooms.map((r) => (r.id === next.id ? next : r)),
            );
            changing(undefined);
            if (roomEdit === "new") start(next.id);
          }}
        />
      )}
      <footer className="line">
        <Monitor size={13} />
        本机 <span className="grow" />
        交互原型 · 模拟数据 · 刷新重置
      </footer>
    </div>
  );
}
