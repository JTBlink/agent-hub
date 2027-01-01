import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  FolderKanban,
  MessageSquare,
  Users,
} from "lucide-react";
import { type Job, type Person, states, plans } from "./model";
import { Badge, Face, TaskLine } from "./parts";
type Props = {
  page: string;
  team: string;
  people: Person[];
  jobs: Job[];
  job: Job;
  plan: number;
  status: number;
  note: string;
  write: (n: string) => void;
  task: (j: Job) => void;
  change: (j: Job) => void;
  manage: () => void;
  open: (id: string) => void;
  show: (page: string) => void;
  inspect: (i: number) => void;
  start: (owner: string, body: string, job?: Job) => void;
  filter: (i: number) => void;
  teamPage: () => void;
};
export function TeamPages({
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
}: Props) {
  const teamMembers = people.filter((p) => p.team);
  const list = jobs.filter((j) => status === -1 || status === j.stage);
  return (
    <>
      {" "}
      {page === "team" && (
        <>
          <div className="teambanner line wrap">
            <Face big kind="team" />
            <div className="grow">
              <h1>{team}</h1>
              <small>自动化任务小队 · {people[0].name} 担任队长</small>
            </div>
            <button className="outline-action" onClick={() => open("coco")}>
              <MessageSquare size={15} />
              联系队长
            </button>
          </div>
          <div className="line wrap crew">
            {teamMembers.map((p) => (
              <button
                className="line subtle"
                onClick={() => open(p.id)}
                key={p.id}
              >
                <Bot size={16} />
                {p.name}
              </button>
            ))}
            <button className="line accent" onClick={manage}>
              <Users size={15} />
              管理成员
            </button>
          </div>
          <button className="planlink row" onClick={() => show("plans")}>
            <Clock3 size={18} />
            <span className="grow">
              <b>LoopAgent · 5 项自动化任务</b>
              <small>5 项暂停，待分配执行设备</small>
            </span>
            <ChevronRight size={16} />
          </button>
          <div className="line heading">
            <h2 className="grow">任务进度</h2>
            <small>示例任务</small>
          </div>
          <div className="filters">
            {["全部", ...states].map((s, i) => (
              <button
                key={s}
                aria-pressed={status === i - 1}
                onClick={() => filter(i - 1)}
              >
                {s}
                {" · "}
                {i === 0
                  ? jobs.length
                  : jobs.filter((j) => j.stage === i - 1).length}
              </button>
            ))}
          </div>
          <div className="blocklist">
            {list.map((j) => (
              <TaskLine key={j.id} job={j} open={() => task(j)} />
            ))}
            {!list.length && <p className="soft">当前阶段暂无任务</p>}
          </div>
        </>
      )}
      {page === "plans" && (
        <>
          <h2>LoopAgent · 关联计划</h2>
          <p>查看原有任务的执行频率与分工。此处仅展示脱敏示例。</p>
          {plans.map(([n, time, desc], i) => (
            <div key={n} className="plan">
              <button
                className="row"
                onClick={() => inspect(plan === i ? -1 : i)}
              >
                <Clock3 size={17} />
                <span className="grow">
                  <b>{n}</b>
                  <small>{time}</small>
                </span>
                <small>已暂停</small>
                {i === plan ? (
                  <ChevronDown size={15} />
                ) : (
                  <ChevronRight size={15} />
                )}
              </button>
              {plan === i && (
                <div className="soft">
                  <p>{desc} · 待分配设备</p>
                  <button
                    className="accent"
                    onClick={() =>
                      start("coco", "帮我检查「" + n + "」的执行条件。")
                    }
                  >
                    询问 Coco <ArrowRight size={14} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {page === "task" && (
        <div className="form">
          <div className="line wrap">
            <small>#{job.id}</small>
            <h1 className="grow">{job.name}</h1>
            <Badge stage={job.stage} />
          </div>
          <div className="line wrap muted">
            <FolderKanban size={15} />
            {job.project} · {job.source} · {team}
          </div>
          <div className="steps">
            {states.map((label, i) => (
              <div key={label} data-past={job.stage >= i}>
                {job.stage > i ? <Check size={14} /> : i + 1} {label}
              </div>
            ))}
          </div>
          <div className="line wrap">
            <h2 className="grow">执行记录</h2>
            <button
              className="outline-action"
              onClick={() => start(job.owner, "", job)}
            >
              <MessageSquare size={14} />
              询问 {people.find((p) => p.id === job.owner)?.name}
            </button>
          </div>
          <div className="timeline">
            {job.notes.map((n, i) => (
              <p key={i}>{n}</p>
            ))}
            {!job.notes.length && <p>等待开始</p>}
          </div>
          {job.stage !== 3 && (
            <>
              <label>
                补充说明
                <textarea
                  rows={2}
                  placeholder="补充验证依据或退回原因"
                  value={note}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <div className="actions">
                {job.stage === 2 && (
                  <button
                    className="outline-action"
                    disabled={!note.trim()}
                    onClick={() =>
                      change({
                        ...job,
                        stage: 1,
                        notes: [...job.notes, "退回修正 · " + note],
                      })
                    }
                  >
                    退回修正
                  </button>
                )}
                <button
                  className="app-button-primary"
                  disabled={job.stage === 2 && !note.trim()}
                  onClick={() =>
                    change({
                      ...job,
                      stage: job.stage + 1,
                      notes: [
                        ...job.notes,
                        note.trim() ||
                          ["已接单", "已提交验证结果", "验收通过"][job.stage],
                      ],
                    })
                  }
                >
                  {["开始处理", "提交验收", "验收并归档"][job.stage]}
                </button>
              </div>
            </>
          )}
          <button className="link" onClick={teamPage}>
            查看 {team} 的全部任务 <ArrowRight size={14} />
          </button>
        </div>
      )}
    </>
  );
}
