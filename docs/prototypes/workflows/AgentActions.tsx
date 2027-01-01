import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Workflow,
  Monitor,
  ShieldCheck,
} from "lucide-react";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { AgentPage } from "./AgentPage";
import {
  available,
  assign,
  suggestMembers,
  progress,
  accept,
  handler,
  hosts,
  leader,
  resolveBlock,
  type Assignment,
  type Member,
  type Ticket,
} from "./agentData";
import { Avatar } from "./AgentProfile";

export function AssignPage({
  plan,
  person,
  people,
  initial,
  submit,
  close,
}: {
  person: Member;
  people: Member[];
  plan?: number;
  initial: string;
  submit: (a: Assignment) => void;
  close: () => void;
}) {
  const [title, set] = useState(initial);

  const options =
    person.id === leader && person.team
      ? people.filter((m) => m.team)
      : [person];
  const candidates = suggestMembers(initial, options);
  const [id, pick] = useState(candidates[0]?.id ?? person.id);
  const [collaborator, add] = useState(candidates[1]?.id ?? "");
  const target = options.find((m) => m.id === id)!;
  const partner = options.find((m) => m.id === collaborator);
  const job = assign(title, partner ? [target, partner] : [target]);
  return (
    <AgentPage title={plan ? "模拟触发 · 分派任务" : "分派任务"} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (job) submit({ ...job, plan });
        }}
      >
        <label>
          任务说明
          <textarea
            rows={3}
            required
            maxLength={280}
            placeholder="描述要完成的工作、范围和交付物"
            value={title}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <div>
          交给哪位 Agent
          <ThemedSelect
            aria-label="执行成员"
            className="app-input w-full"
            value={id}
            onChange={(e) => {
              pick(e.target.value);
              if (collaborator === e.target.value) add("");
            }}
          >
            {options.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </ThemedSelect>
        </div>
        <div className="line">
          <Avatar person={target} />
          <div>
            <b>
              {target.name} · {target.tool}
            </b>
            <p>{target.goal}</p>
          </div>
        </div>
        <p className="line">
          <Monitor size={16} />
          {hosts[target.host]}
        </p>
        {options.length > 1 && (
          <div>
            协作成员 · 可选
            <ThemedSelect
              aria-label="协作成员"
              className="app-input w-full"
              value={collaborator}
              onChange={(e) => add(e.target.value)}
            >
              <option value="">独立执行</option>
              {options
                .filter((m) => m.id !== id)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {hosts[m.host]}
                  </option>
                ))}
            </ThemedSelect>
            {partner && (
              <p className="ag-hint">
                并行协作 · {partner.name} 使用 {partner.tool}{" "}
                只读核验。两份结果齐全后才能验收。
              </p>
            )}
          </div>
        )}
        <p role="status">
          {available(target) && (!partner || available(partner))
            ? "仅模拟本次派单，不更改已有计划。"
            : "机器离线，恢复连接后才能接单。"}
        </p>
        <button className="app-button-primary" disabled={!job}>
          确认分派
        </button>
      </form>
    </AgentPage>
  );
}

export function TicketPage({
  ticket: t,
  people,
  close,
  update,
  flow,
}: {
  ticket: Ticket;
  people: Member[];
  close: () => void;
  update: (ticket: Ticket) => void;
  flow: () => void;
}) {
  const owner = people.find((m) => m.id === handler(t))!;
  const [reply, set] = useState("");
  return (
    <AgentPage title={"#" + t.id + " · " + t.title} close={close}>
      <div className="line">
        <Avatar person={owner} />
        <div>
          <b>{owner.name}</b>
          <small>目标平台 · {t.platform}</small>
        </div>
      </div>
      <h3>{t.activity}</h3>
      <p>{t.next}</p>
      <h3>交接记录</h3>
      <p className="line">
        <CheckCircle2 size={15} />
        {t.sourceRoom ?? "AIWorker"} · 已登记工单
      </p>
      {t.id === 1416 && (
        <>
          <p className="line">
            <CheckCircle2 size={15} />
            修复员 · 提交候选版本 R7
          </p>
          <p className="line">
            <ShieldCheck size={15} />
            审查员 · R7 只读审查通过
          </p>
          <p className="line">
            <CircleDot size={15} />
            工作站 A · Windows 验证员已接单
          </p>
        </>
      )}
      {t.id !== 1416 && (
        <p className="line">
          <CircleDot size={15} />
          {owner.name} · {t.activity}
        </p>
      )}
      {t.log?.map((msg, i) => (
        <p className="line" key={i}>
          <CheckCircle2 size={15} />
          {msg}
        </p>
      ))}
      {t.blocked && t.id !== 1416 && (
        <label>
          补充信息
          <textarea
            value={reply}
            onChange={(e) => set(e.target.value)}
            placeholder="补充系统版本、日志或复现步骤"
            rows={3}
          />
        </label>
      )}
      <div className="line wrap">
        {t.step && (
          <button className="app-button-secondary" onClick={flow}>
            <Workflow size={15} />
            查看流程
          </button>
        )}
        <span className="grow" />
        {t.blocked ? (
          <button
            className="app-button-primary"
            disabled={t.id !== 1416 && !reply.trim()}
            onClick={() => update(resolveBlock(t, reply))}
          >
            {t.id === 1416 ? "核对原运行" : "提交补充信息"}
            <ArrowRight size={15} />
          </button>
        ) : (
          <button className="app-button-primary" onClick={close}>
            返回概览
          </button>
        )}
      </div>
    </AgentPage>
  );
}

export function RunPage({
  job,
  people,
  update,
  close,
}: {
  job: Assignment;
  people: Member[];
  update: (j: Assignment) => void;
  close: () => void;
}) {
  const results = progress(job);
  const stage = job.done ? 4 : results === job.participants.length ? 3 : 2;
  return (
    <AgentPage title={job.done ? "任务已验收" : "协作进度"} close={close}>
      <h3>{job.title}</h3>
      {job.plan && (
        <div className="sq-stages">
          {["触发", "分派", "执行", "验收", "归档"].map((name, i) => (
            <span
              key={name}
              className={i < stage || job.done ? "passed" : ""}
              aria-current={i === stage ? "step" : undefined}
            >
              {name}
            </span>
          ))}
        </div>
      )}
      {job.returned && <p>已退回原执行成员，请修正后重新提交结果。</p>}
      {job.description && <p className="gc-summary">{job.description}</p>}
      <p role="status">
        已收到 {results} / {job.participants.length} 份结果
      </p>
      {job.participants.map((p, i) => {
        const owner = people.find((m) => m.id === p.member)!;
        return (
          <div key={p.member} className="line wrap">
            <Avatar person={owner} />
            <div className="grow">
              <b>
                {owner.name} · {i ? "只读核验" : "执行"}
              </b>
              <small>
                {hosts[p.host]} · {p.tool}
              </small>
            </div>
            {p.reported ? (
              <span className="line">
                <CheckCircle2 size={15} />
                {i ? "核验通过" : "已交付"}
              </span>
            ) : (
              <button
                className="app-button-secondary"
                onClick={() =>
                  update({
                    ...job,
                    returned: false,
                    participants: job.participants.map((v) =>
                      v === p ? { ...v, reported: true } : v,
                    ),
                  })
                }
              >
                模拟返回结果
              </button>
            )}
          </div>
        );
      })}
      {job.plan && !job.done && results === job.participants.length && (
        <button
          className="app-button-secondary"
          onClick={() =>
            update({
              ...job,
              returned: true,
              participants: job.participants.map((p) => ({
                ...p,
                reported: false,
              })),
            })
          }
        >
          退回修正
        </button>
      )}
      {job.done ? (
        <button className="app-button-primary" onClick={close}>
          完成
        </button>
      ) : (
        <button
          className="app-button-primary"
          disabled={results !== job.participants.length}
          onClick={() => update(accept(job))}
        >
          {job.plan ? "确认验收并归档" : "确认验收"}
        </button>
      )}
    </AgentPage>
  );
}
