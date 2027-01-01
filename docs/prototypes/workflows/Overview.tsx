import type { Ticket } from "./agentData";
import { examples } from "./templates";
import { useState } from "react";
import {
  Bot,
  Plus,
  Play,
  FileSearch,
  Send,
  ClipboardList,
  Wrench,
  ArrowRight,
  ChevronRight,
  AlarmClock,
  Inbox,
  Activity,
  Monitor,
  CircleAlert,
  Search,
  GitPullRequest,
  GitMerge,
  Workflow,
  PanelsTopLeft,
  CheckCircle2,
  Clock3,
} from "lucide-react";
import { Dialog } from "./Dialogs";
import { isStart, type Flow } from "./model";
import "./overview.css";

const views = [
  { id: 1, name: "协作流程", Icon: Workflow },
  { id: 0, name: "工单看板", Icon: PanelsTopLeft },
  { id: 2, name: "触发计划", Icon: AlarmClock },
];
const lanes = ["待分诊", "处理中", "待核验", "已交付"];
const statusIcons = [Inbox, Activity, Clock3, CheckCircle2];
const roles = [
  ["本机处理", "就绪缺陷由本机复现、修复并验证，空闲时分诊。"],
  ["接收反馈", "查重并关联已有 Issue，或登记新工单。"],
  ["远端处理", "按平台匹配空闲机器，先回读旧任务再派单。"],
  ["巡检", "只读核对执行锁、失败记录与缺失回执。"],
  ["合入后复盘", "只统计已合入且证据版本一致的记录。"],
];
type Props = {
  tickets: Ticket[];
  flows: Flow[];
  open: (i: number, id?: string) => void;
};

function TicketBoard({ tickets, flows, open }: Props) {
  const [only, setOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [ticket, show] = useState<Ticket>();
  const result = tickets.filter(
    (t) =>
      (!only || t.blocked) &&
      ("#" + t.id + t.title + t.platform + t.activity)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const origins = [
    ...new Set(
      ticket?.step
        ? [
            1,
            ...(ticket.lane ? [ticket.platform === "macOS" ? 0 : 2] : []),
            ticket.step[0],
          ]
        : [],
    ),
  ];
  return (
    <>
      <div className="board-filters line wrap">
        <div className="search line">
          <Search size={15} />
          <input
            aria-label="查找工单"
            placeholder="工单号、标题或平台"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          className="attention line"
          aria-pressed={only}
          onClick={() => setOnly(!only)}
        >
          <CircleAlert size={14} />
          需要我处理 · {tickets.filter((t) => t.blocked).length}
        </button>
        <span className="grow" />
        <small>示例快照 · {result.length} 张工单</small>
      </div>
      {result.length ? (
        <div className="lanes">
          {lanes.map((name, i) => {
            const Icon = statusIcons[i],
              rows = result.filter((t) => t.lane === i);
            return (
              <section key={name} className={"lane lane-" + i}>
                <div className="line lane-title">
                  <Icon size={16} />
                  <b>{name}</b>
                  <small>{rows.length}</small>
                </div>
                {rows.map((t) => (
                  <button
                    className="ticket"
                    key={t.id}
                    aria-label={`#${t.id} ${t.title} · ${t.platform} · ${t.activity}`}
                    onClick={() => show(t)}
                  >
                    <div className="line">
                      <small className="grow">#{t.id}</small>
                      <small>{t.platform}</small>
                    </div>
                    <strong>{t.title}</strong>
                    <div
                      className={
                        "line ticket-status " + (t.blocked ? "blocked" : "")
                      }
                    >
                      {t.blocked ? (
                        <CircleAlert size={14} />
                      ) : t.merged ? (
                        <GitMerge size={14} />
                      ) : t.mr ? (
                        <GitPullRequest size={14} />
                      ) : (
                        <span className="pulse" />
                      )}
                      {t.activity}
                    </div>
                  </button>
                ))}
                {!rows.length && <p className="empty-lane">暂无工单</p>}
              </section>
            );
          })}
        </div>
      ) : (
        <p className="empty-lane">
          没有匹配的工单。
          <button
            className="jump"
            onClick={() => {
              setOnly(false);
              setQuery("");
            }}
          >
            清空筛选
          </button>
        </p>
      )}
      {ticket && (
        <Dialog
          title={"#" + ticket.id + " · " + ticket.title}
          close={() => show(undefined)}
        >
          <div className="line">
            <Monitor size={16} />
            {ticket.platform}
            <ChevronRight size={14} />
            {lanes[ticket.lane]}
            {ticket.mr && <span>· MR !{ticket.mr}</span>}
          </div>
          <h3>{ticket.activity}</h3>
          <p>
            <b>下一步 </b>
            {ticket.next}
          </p>
          {ticket.log?.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {origins.length > 0 && <h3>处理轨迹</h3>}
          {origins.map((id, i) => {
            const last = i === origins.length - 1;
            const step = last
              ? ticket.step?.[1]
              : id === 1
                ? "n7"
                : id === 2
                  ? "n6"
                  : "n8";
            const target = examples[id].nodes.find((n) => n.id === step);
            const exists = flows[id].nodes.some((n) => n.id === step);
            return (
              <button
                key={id}
                className="trail line"
                onClick={() => {
                  show(undefined);
                  open(id, exists ? step : undefined);
                }}
              >
                {last ? <Activity size={17} /> : <CheckCircle2 size={17} />}
                <div className="grow">
                  {examples[id].name}
                  <small>
                    {target?.name}
                    {!exists && " · 草稿中已移除"}
                  </small>
                </div>
                {flows[id] === examples[id] ? "查看流程" : "查看草稿"}
                <ChevronRight size={14} />
              </button>
            );
          })}
          {ticket.blocked && (
            <button
              className="jump"
              onClick={() => {
                show(undefined);
                open(3, "n3");
              }}
            >
              查看巡检规则 <ArrowRight size={14} />
            </button>
          )}
        </Dialog>
      )}
    </>
  );
}
type StageActions = {
  simulate: (index: number) => void;
  running: boolean[];
};
function schedule(flow: Flow) {
  const node = flow.nodes.find(isStart);
  return node?.kind === "manual"
    ? "手动触发"
    : (node?.value ?? "未设置触发条件");
}

function Relationships({
  flows,
  open,
  simulate,
  running,
}: Omit<Props, "tickets"> & StageActions) {
  function stage(i: number) {
    const flow = flows[i];
    const Icon = [Wrench, Inbox, Send, FileSearch, ClipboardList][i];
    return (
      <section className="stage">
        <button
          className="stage-open"
          onClick={() => open(i)}
          aria-label={`打开画布 · ${flow.name}`}
        >
          <span className="line stage-type">
            <Icon size={15} />
            {roles[i][0]}
            {flow !== examples[i] && (
              <span className="stage-draft">草稿已修改</span>
            )}
          </span>
          <span className="line stage-name">
            <strong className="grow">{flow.name}</strong>
            <ChevronRight size={16} />
          </span>
          <span className="stage-description">{roles[i][1]}</span>
        </button>
        <div className="stage-footer line">
          <button
            className="line stage-time"
            title="查看触发步骤"
            aria-label={`查看触发步骤 · ${flow.name} · ${schedule(flow)}`}
            onClick={() => open(i, flow.nodes.find(isStart)?.id)}
          >
            <Clock3 size={13} />
            <span className="truncate">{schedule(flow)}</span>
          </button>
          <button
            className="line stage-play"
            onClick={() => simulate(i)}
            aria-label={`${running[i] ? "继续模拟" : "模拟运行"} · ${flow.name}`}
          >
            <Play size={12} />
            {running[i] ? "继续模拟" : "模拟运行"}
          </button>
        </div>
      </section>
    );
  }
  return (
    <div className="relations">
      <p>{flows.length} 条工作流独立触发，箭头表示工单与合入记录的流向。</p>
      <div className="map-row">
        {stage(1)}
        <span>
          就绪工单
          <ArrowRight size={18} />
        </span>
        <div className="branches">
          {stage(0)}
          {stage(2)}
        </div>
        <span>
          已合入 MR
          <ArrowRight size={18} />
        </span>
        {stage(4)}
      </div>
      <div className="observer">{stage(3)}</div>
    </div>
  );
}
export function Overview({
  tickets,
  flows,
  open,
  view,
  setView,
  simulate,
  running,
  create,
  showCreate,
}: Props &
  StageActions & {
    view: number;
    setView: (view: number) => void;
    create: () => void;
    showCreate: boolean;
  }) {
  const attention = tickets.filter((ticket) => ticket.blocked).length;
  return (
    <main className="overview" aria-label="LoopAgent 总览">
      <div className="overview-head">
        <div className="line bot-title">
          <span className="avatar">
            <Bot size={23} />
          </span>
          <div className="grow">
            <h1>LoopAgent</h1>
            <p>接收用户反馈，跟踪缺陷修复、交付与复盘。</p>
          </div>
          <a href="#studio" className="app-button-secondary">
            <Workflow size={15} />
            多机编排
          </a>
          {showCreate && (
            <button className="app-button-primary" onClick={create}>
              <Plus size={15} />
              新建工作流
            </button>
          )}
        </div>
        <div className="view-switch line">
          {views.map(({ name, id: i, Icon }) => {
            return (
              <button
                key={name}
                className="line"
                aria-pressed={view === i}
                onClick={(e) => {
                  setView(i);
                  e.currentTarget.closest("main")?.scrollTo(0, 0);
                }}
              >
                <Icon size={15} />
                {name}
                {i === 0 && attention > 0 && (
                  <span
                    className="board-count"
                    aria-hidden="true"
                    title={`${attention} 张工单需要处理`}
                  >
                    {attention}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="overview-body">
        {view === 0 ? (
          <TicketBoard
            key={tickets.length}
            tickets={tickets}
            flows={flows}
            open={open}
          />
        ) : view === 1 ? (
          <Relationships
            flows={flows}
            open={open}
            simulate={simulate}
            running={running}
          />
        ) : (
          <div className="schedules">
            <p>
              选择一项查看或修改触发步骤。调整仅保存在草稿里，不会更改自动化任务的日程。
            </p>
            {flows.map((f, i) => {
              const trigger = f.nodes.find(isStart);
              return (
                <button
                  className="line"
                  key={i}
                  onClick={() => open(i, trigger?.id)}
                >
                  <Clock3 size={16} />
                  <b className="grow">{f.name}</b>
                  <span>{schedule(f)}</span>
                  <ChevronRight size={15} />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
