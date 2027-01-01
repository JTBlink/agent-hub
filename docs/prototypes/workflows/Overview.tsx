import { Bot } from "lucide-react";
import { useState } from "react";
import {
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

const views = ["工单看板", "协作流程", "触发计划"];
const lanes = ["待分诊", "处理中", "待核验", "已交付"];
const statusIcons = [Inbox, Activity, Clock3, CheckCircle2];
const roles = [
  ["本机处理", "就绪缺陷由本机复现、修复并验证，空闲时分诊。"],
  ["接收反馈", "查重并关联已有 Issue，或登记新工单。"],
  ["远端处理", "按平台匹配空闲机器，先回读旧任务再派单。"],
  ["巡检", "只读核对执行锁、失败记录与缺失回执。"],
  ["合入后复盘", "只统计已合入且证据版本一致的记录。"],
];
type Ticket = {
  id: number;
  title: string;
  platform: string;
  lane: number;
  step: [number, string];
  activity: string;
  next: string;
  blocked?: boolean;
  mr?: number;
  merged?: boolean;
};
const tickets: Ticket[] = [
  {
    id: 1428,
    title: "休眠唤醒后无法切换输入法",
    platform: "Windows",
    lane: 0,
    step: [1, "n5"],
    activity: "缺少复现日志",
    next: "补齐环境版本和日志，再核对是否为已有问题。",
    blocked: true,
  },
  {
    id: 1426,
    title: "切换应用后候选栏位置偏移",
    platform: "macOS",
    lane: 0,
    step: [1, "n3"],
    activity: "正在核对重复反馈",
    next: "比对版本和复现步骤，决定补充原单还是新建。",
  },
  {
    id: 1424,
    title: "快捷键切换后首个字符丢失",
    platform: "macOS",
    lane: 1,
    step: [0, "n4"],
    activity: "Codex 正在复现",
    next: "补充失败测试并修复，交给本机验证。",
  },
  {
    id: 1421,
    title: "多屏缩放下候选词窗口被遮挡",
    platform: "Windows",
    lane: 1,
    step: [2, "n6"],
    activity: "工作站 A 正在验证",
    next: "远端结束后读回报告和 MR，再释放执行锁。",
  },
  {
    id: 1419,
    title: "登录后输入法服务未自动启动",
    platform: "Linux",
    lane: 1,
    step: [2, "n4"],
    activity: "已分配到工作站 B",
    next: "检查远端接收状态，同一台设备同时只处理一单。",
  },
  {
    id: 1416,
    title: "升级后个人词库同步失败",
    platform: "Windows",
    lane: 2,
    step: [2, "n2"],
    activity: "远端回执缺失",
    next: "先核对远端执行记录与已提交的 MR，确认结果前不重复派单。",
    blocked: true,
  },
  {
    id: 1414,
    title: "切换中英文后状态图标未刷新",
    platform: "macOS",
    lane: 2,
    step: [0, "n6"],
    activity: "等待外部回归报告",
    next: "检查报告对应的构建版本，再确认是否满足交付条件。",
  },
  {
    id: 1412,
    title: "修复高分屏下的工具栏错位",
    platform: "Linux",
    lane: 3,
    step: [2, "n2"],
    activity: "已提交，等待评审",
    next: "等待评审与合入。提交 MR 不代表工单已关闭。",
    mr: 318,
  },
  {
    id: 1409,
    title: "修复自定义短语导入时的乱码",
    platform: "macOS",
    lane: 3,
    step: [4, "n3"],
    activity: "已合入，复盘中",
    next: "关联本次修复与测试证据，整理复盘建议。",
    mr: 315,
    merged: true,
  },
];
type Props = { flows: Flow[]; open: (i: number, id?: string) => void };

function TicketBoard({ flows, open }: Props) {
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
      ticket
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
          <h3>处理轨迹</h3>
          {origins.map((id, i) => {
            const last = i === origins.length - 1;
            const step = last
              ? ticket.step[1]
              : id === 1
                ? "n7"
                : id === 2
                  ? "n6"
                  : "n8";
            const target = flows[id].nodes.find((n) => n.id === step);
            return (
              <button
                key={id}
                className="trail line"
                onClick={() => {
                  show(undefined);
                  open(id, step);
                }}
              >
                {last ? <Activity size={17} /> : <CheckCircle2 size={17} />}
                <div className="grow">
                  {flows[id].name}
                  <small>{target?.name || "查看当前定义"}</small>
                </div>
                查看流程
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
function Relationships({ flows, open }: Props) {
  const stage = (i: number) => (
    <button className="stage" onClick={() => open(i)}>
      <small>{roles[i][0]}</small>
      <div className="line">
        <strong className="grow">{flows[i].name}</strong>
        <ChevronRight size={16} />
      </div>
      <p>{roles[i][1]}</p>
    </button>
  );
  return (
    <div className="relations">
      <p>各工作流独立触发。箭头表示通过工单和合入记录传递的信息。</p>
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
export function Overview({ flows, open }: Props) {
  const [view, setView] = useState(0);
  return (
    <main className="overview" aria-label="AIWorker 总览">
      <div className="overview-head">
        <div className="line bot-title">
          <span className="avatar">
            <Bot size={23} />
          </span>
          <div>
            <h1>AIWorker</h1>
            <p>接收用户反馈，跟踪缺陷修复、交付与复盘。</p>
          </div>
        </div>
        <div className="view-switch line">
          {views.map((name, i) => {
            const Icon = [PanelsTopLeft, Workflow, AlarmClock][i];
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
              </button>
            );
          })}
        </div>
      </div>
      <div className="overview-body">
        {view === 0 ? (
          <TicketBoard flows={flows} open={open} />
        ) : view === 1 ? (
          <Relationships flows={flows} open={open} />
        ) : (
          <div className="schedules">
            <p>
              每条工作流独立安排时间。选择一行查看或修改触发步骤，修改仅保存在草稿里。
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
                  <span>
                    {trigger?.kind === "manual"
                      ? "手动触发"
                      : (trigger?.value ?? "未设置")}
                  </span>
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
