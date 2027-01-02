import { useState } from "react";
import {
  ChevronDown,
  ListTodo,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  PanelsTopLeft,
  ClipboardCheck,
  Plus,
  Search,
  Clock3,
} from "lucide-react";
import {
  SegmentedTabs,
  SegmentedTabPanel,
} from "../../../src/components/SegmentedTabs";
import { MixedChats } from "./MixedChats";
import { WorkspaceList } from "./WorkspaceList";
import type { Chat, Job, Person, Room } from "./model";
import { Face, IconButton } from "./parts";
import "./directory.css";

type Props = {
  people: Person[];
  rooms: Room[];
  threads: Chat[];
  jobs: Job[];
  page: string;
  chat: Chat;
  visible: boolean;
  project?: string;
  member: (person?: Person) => void;
  group: (room?: Room) => void;
  manage: () => void;
  show: (page: string) => void;
  open: (id: string) => void;
  start: () => void;
  teamPage: () => void;
  task: (job: Job) => void;
  assign: () => void;
  select: (id: string) => void;
  workspace: (name: string) => void;
};

export function Directory(props: Props) {
  const {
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
    task,
    teamPage,
    assign,
    select,
    workspace,
  } = props;
  const [view, choose] = useState<"projects" | "status" | "tasks">(
    page === "team" ? "tasks" : "projects",
  );
  const [query, search] = useState("");
  const pending = jobs.filter((job) => job.stage === 2);
  const match = (value: string) =>
    value.toLowerCase().includes(query.trim().toLowerCase());
  const agents = people.filter((p) => match(p.name + p.role + p.host));
  const reviews = pending.filter((j) => match("#" + j.id + j.name + j.project));
  const active = page === "chat" && !project ? chat.owner : undefined;
  return (
    <nav aria-label="Bot 目录" className="directory" hidden={!visible}>
      <div className="viewtools">
        <SegmentedTabs
          id="directory"
          className="flex shrink-0 gap-0.5"
          buttonClassName="view-choice"
          labelClassName="sr-only"
          label="侧栏视图"
          tabs={[
            {
              id: "projects",
              label: "工作空间",
              icon: (
                <span title="工作空间">
                  <PanelsTopLeft size={17} />
                </span>
              ),
            },
            {
              id: "status",
              label: "Agent 状态",
              icon: (
                <span title="Agent 状态">
                  <ListTodo size={17} />
                </span>
              ),
            },
            {
              id: "tasks",
              label: "任务",
              icon: (
                <span className="line" title="任务">
                  <ClipboardCheck size={17} />
                  {!!pending.length && (
                    <span
                      className="review-count"
                      aria-label={pending.length + " 项待验收"}
                    >
                      {pending.length}
                    </span>
                  )}
                </span>
              ),
            },
          ]}
          selected={view}
          onSelect={(v) => {
            choose(v);
            search("");
            if (v === "tasks") teamPage();
          }}
        />
        <button disabled title="Herdr 会话 · HC · default" className="text-xs">
          <span className="truncate">HC · default</span>
          <ChevronDown size={12} />
        </button>
        <button disabled title="删除会话">
          <Trash2 size={14} />
        </button>
        <button disabled title="刷新工作空间" className="ml-auto">
          <RefreshCw size={14} />
        </button>
        <button disabled title="Herdr 更多操作">
          <MoreHorizontal size={14} />
        </button>
      </div>
      <SegmentedTabPanel
        id="directory"
        tab="projects"
        active={view === "projects"}
        className="directory-panel ws-panel"
      >
        <MixedChats
          {...{
            people,
            rooms,
            threads,
            active,
            member,
            group,
            manage,
            start,
            open,
            select,
          }}
          managing={page === "members"}
        />
        <WorkspaceList active={project} open={workspace} />
      </SegmentedTabPanel>
      {(["status", "tasks"] as const).map((id) => (
        <SegmentedTabPanel
          key={id}
          id="directory"
          tab={id}
          active={view === id}
          className="directory-panel"
        >
          <header className="line">
            <h2 className="grow">{id === "tasks" ? "任务" : "Agent 状态"}</h2>
            {id === "tasks" && (
              <IconButton title="分派任务" onClick={assign}>
                <Plus />
              </IconButton>
            )}
          </header>
          <div className="line search">
            <Search size={14} />
            <input
              className="grow"
              value={query}
              onChange={(e) => search(e.target.value)}
              aria-label="搜索"
              placeholder={
                id === "tasks" ? "搜索任务或群组" : "搜索 Bot 或机器"
              }
            />
          </div>
          <div className="scroll">
            {id === "status" ? (
              agents.map((p) => (
                <button
                  key={p.id}
                  className="row"
                  onClick={() => {
                    choose("projects");
                    open(p.id);
                  }}
                >
                  <Face />
                  <span className="grow">
                    <b>{p.name}</b>
                    <small>
                      {p.tool} · {p.host}
                    </small>
                  </span>
                  <small>{p.id === "reviewer" ? "执行中" : "空闲"}</small>
                </button>
              ))
            ) : (
              <>
                <button
                  className="row"
                  data-active={page === "team"}
                  onClick={teamPage}
                >
                  <ClipboardCheck size={16} />
                  全部任务
                  <span className="grow" />
                  {jobs.length}
                </button>
                <h3>待验收 · {reviews.length}</h3>
                {reviews.map((j) => (
                  <button className="thread" key={j.id} onClick={() => task(j)}>
                    <span className="grow">{j.name}</span>
                    <small>#{j.id}</small>
                  </button>
                ))}
                <h3>群组</h3>
                {rooms
                  .filter((r) => match(r.name))
                  .map((r) => (
                    <button
                      key={r.id}
                      className="row"
                      onClick={() => {
                        choose("projects");
                        open(r.id);
                      }}
                    >
                      <Face kind="room" />
                      <span className="grow">{r.name}</span>
                      <small>
                        {
                          jobs.filter((j) => j.roomId === r.id && j.stage !== 3)
                            .length
                        }{" "}
                        项未完成
                      </small>
                    </button>
                  ))}
                <button className="sectionline" onClick={() => show("plans")}>
                  <Clock3 size={15} />
                  自动化任务
                </button>
              </>
            )}
          </div>
        </SegmentedTabPanel>
      ))}
    </nav>
  );
}
