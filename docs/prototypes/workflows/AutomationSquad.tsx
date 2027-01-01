import { useSyncExternalStore } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Play,
  Settings2,
  Workflow,
} from "lucide-react";
import { AgentPage } from "./AgentPage";
import { Avatar } from "./AgentProfile";
import {
  flowIds,
  previewTasks,
  subscribe,
  getVersion,
} from "./automationPreview";
import { leader, progress, type Assignment, type Member } from "./agentData";
import { isStart, type Flow } from "./model";
import "./squad.css";

export function AutomationSquad({
  name,
  team,
  flows,
  jobs,
  settings,
  simulate,
  openJob,
  openFlow,
  automation,
  close,
}: {
  name: string;
  team: Member[];
  flows: Flow[];
  jobs: Assignment[];
  settings: () => void;
  simulate: (index: number) => void;
  openJob: (job: Assignment) => void;
  openFlow: (i: number) => void;
  automation: () => void;
  close: () => void;
}) {
  useSyncExternalStore(subscribe, getVersion);
  const tasks = previewTasks();
  const runs = jobs.filter((job) => job.plan);
  const owner = team.find((m) => m.id === leader)!;
  return (
    <AgentPage title={name + " · 自动化任务小队"} close={close}>
      <div className="line wrap sq-members">
        <Avatar person={owner} size={36} />
        <div className="grow">
          <b>{owner.name} · 队长</b>
          <small>分诊与派单，跟进执行结果，验收后归档。</small>
        </div>
        {team.slice(1).map((m) => (
          <span className="line" key={m.id}>
            <Avatar person={m} size={23} />
            {m.name}
          </span>
        ))}
        <button className="app-button-secondary" onClick={settings}>
          <Settings2 size={15} />
          小队设置
        </button>
      </div>
      <div className="line wrap">
        <h2 className="grow">自动化任务 · {flows.length}</h2>
        <button className="line ag-blue" onClick={automation}>
          管理计划
          <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="ag-rows">
        {flows.map((flow, i) => {
          const task = tasks.find((t) => flowIds.get(t.id) === i);
          const state = !task
            ? "未关联"
            : task.needs_assignment
              ? "待分配设备"
              : task.status === "active"
                ? "启用"
                : "暂停";
          const trigger = flow.nodes.find(isStart);
          const active = runs.find((j) => !j.done && j.plan === i + 1);
          return (
            <div key={i} className="line sq-plan">
              <button
                className="line grow"
                onClick={() => openFlow(i)}
                title={"查看流程 " + flow.name}
              >
                <Workflow size={16} />
                <span className="grow">
                  <b>{flow.name}</b>
                  <small>
                    {trigger?.kind === "manual"
                      ? "手动触发"
                      : trigger?.value || "未设置"}{" "}
                    · {state}
                  </small>
                </span>
              </button>
              <button
                className="line app-button-secondary"
                onClick={() => (active ? openJob(active) : simulate(i))}
              >
                {active ? <ChevronRight size={14} /> : <Play size={13} />}
                {active ? "查看进度" : "模拟一轮"}
              </button>
            </div>
          );
        })}
      </div>
      <small>模拟仅使用示例数据，不会启动机器或更改计划。</small>
      <h2>本次会话的运行记录</h2>
      {!runs.length ? (
        <p className="ag-muted">选择一条任务模拟执行，再核对结果。</p>
      ) : (
        <div className="ag-rows">
          {runs.map((j, i) => (
            <button className="line ag-work" key={i} onClick={() => openJob(j)}>
              {j.done ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
              <span className="grow">
                {j.title}
                <small>
                  {j.participants
                    .map(
                      (p) =>
                        team.find((m) => m.id === p.member)?.name ||
                        p.displayName,
                    )
                    .join("、")}
                </small>
              </span>
              <span>
                {j.done
                  ? "已归档"
                  : j.returned
                    ? "待修正"
                    : progress(j) === j.participants.length
                      ? "待验收"
                      : "执行中"}
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      )}
    </AgentPage>
  );
}
