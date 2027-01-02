import { useState } from "react";
import { Check, MessagesSquare, Sparkles } from "lucide-react";
import {
  discussion,
  projects,
  type Chat,
  type Person,
  type Room,
  type Job,
} from "./model";
import { roomMembers } from "../../../src/features/agent-team/rooms";
import { Select } from "./parts";

export type Kind = "requirement" | "task";
export type Draft = {
  title: string;
  body: string;
  criteria: string;
  project: string;
};
export type Requirement = Draft & {
  id: number;
  thread: string;
  roomId: string;
  discussion?: number;
};

// The prototype has no model connection. Sample discussions carry a prepared synthesis.
// For free-form input surface explicit decisions and unresolved questions conservatively.
function conclusion(chat: Chat, kind: Kind) {
  const messages = discussion(chat);
  const explicit = messages.filter(
    (l) =>
      /决定|敲定|最终|确定|结论|改为|就按|采用|取消/.test(l.body) &&
      !/未决定|未确定|没确定|待确认|[?？]$/.test(l.body),
  );
  const lastDecision = explicit.at(-1);
  const decision = lastDecision?.body;
  const recent = lastDecision
    ? messages.slice(messages.indexOf(lastDecision))
    : messages;
  if (chat.id === "dev" && messages.length === 3)
    return {
      title:
        kind === "task"
          ? "验证工作空间切换后的聊天草稿"
          : "切换工作空间时保留聊天草稿",
      body:
        kind === "task"
          ? "在普通和窄窗口中分别输入未发送的消息，切换项目和终端后返回原群，检查草稿是否仍然可用。"
          : "用户在群聊中输入内容后，可以切换项目或打开终端。返回原群时，输入框应保留未发送的内容。",
      criteria:
        "返回原群后，草稿内容与切换前一致。其他项目和会话不会显示该草稿。",
      pending: "",
    };
  if (chat.id === "auto" && messages.length === 2)
    return {
      title:
        kind === "task"
          ? "在 Windows 验证升级后的词库同步"
          : "升级后自动同步个人词库",
      body: "升级后的首次同步曾失败。修复已提交，macOS 已通过回归，Windows 仍需验证。",
      criteria: "升级后首次启动能同步个人词库。",
      pending: "Windows 验证结果尚未返回，暂时无法确认修复完成。",
    };
  const requests = messages.filter(
    (m) => !m.from && !/^(验收标准|通过条件|验收条件|待确认)/.test(m.body),
  );
  const latest =
    decision ?? requests.at(-1)?.body ?? messages.at(-1)?.body ?? "";
  const criteria = recent
    .filter((l) => /验收标准|通过条件|验收条件/.test(l.body))
    .at(-1)?.body;
  const unresolved = recent
    .filter((l) => /待确认|尚未|还缺|未决定|未确定|没确定|[?？]$/.test(l.body))
    .at(-1)?.body;
  return {
    title: (/[?？]$/.test(latest) ? chat.title : latest)
      .replace(/^(?:最终方案|最终|结论|决定|改为|就按|敲定|[：: ])+/, "")
      .split(/[。！？\n]/)[0]
      .slice(0, 60),
    body: Array.from(
      new Set([
        /[?？]$/.test(latest) ? "尚未达成结论，需核实后再推进。" : latest,
        ...recent
          .filter(
            (m) =>
              /补充|还需|同时|另外|还要|已完成|已通过|已提交/.test(m.body) &&
              m.body !== unresolved &&
              m.body !== criteria,
          )
          .map((m) => m.body),
      ]),
    ).join("\n"),
    criteria: criteria ?? "",
    pending:
      unresolved ??
      (decision ? "" : "讨论中还没有明确结论，以下内容需要确认。"),
  };
}

export function Conclusion({
  kind,
  chat,
  room,
  people,
  create,
  cancel,
  source,
  initial,
  prefill,
  rooms,
  chooseRoom,
}: {
  kind: Kind;
  chat: Chat;
  room?: Room;
  people: Person[];
  source: boolean;
  initial?: Requirement;
  prefill: string;
  rooms: Room[];
  chooseRoom: (id: string) => void;
  create: (draft: Draft, assignment?: Pick<Job, "owner" | "reviewer">) => void;
  cancel: () => void;
}) {
  const task = kind === "task";
  const [summary] = useState(() =>
    source
      ? conclusion(chat, kind)
      : { title: "", body: "", criteria: "", pending: "" },
  );
  const [draft, set] = useState<Draft>(
    () =>
      initial ?? {
        title: prefill.slice(0, 60) || summary.title,
        body: prefill || summary.body,
        criteria: summary.criteria,
        project: chat.project || "",
      },
  );
  const [executor, pick] = useState(() => {
    if (
      !(source || initial) ||
      !room ||
      (initial && initial.thread !== chat.id)
    )
      return "";
    const suggested = discussion(chat)
      .slice(0, initial?.discussion)
      .reverse()
      .find((l) => /分给|交给|负责执行/.test(l.body));
    return (
      people.find(
        (p) => room.ids.includes(p.id) && suggested?.body.includes(p.name),
      )?.id ?? ""
    );
  });
  const [review, check] = useState("");
  const members = room ? roomMembers(room.ids, people) : [];
  const eligible = members.filter((p) => p.projects.includes(draft.project));
  const owner =
    eligible.find((p) => p.id === executor) ??
    eligible.find((p) => p.id === room?.replyTo) ??
    eligible[0];
  const ready =
    !!room &&
    !!draft.title.trim() &&
    !!draft.body.trim() &&
    !!draft.project &&
    (!task || !!owner);
  const edit = (patch: Partial<Draft>) => set({ ...draft, ...patch });
  return (
    <div className="form conclusion">
      {source && room && (
        <div className="summary-origin">
          <div className="line">
            <Sparkles size={16} />
            <b>群聊总结</b>
            <span className="grow" />
            <small>原型模拟</small>
          </div>
          <span className="line">
            <MessagesSquare size={14} />
            {room.name} · {chat.title} · {discussion(chat).length} 条讨论消息
          </span>
          {summary.pending && <p role="status">待确认 · {summary.pending}</p>}
        </div>
      )}
      {!source && !initial && (
        <label>
          所属群组
          <Select
            label="所属群组"
            value={room?.id ?? ""}
            options={[["", "选择群组"], ...rooms.map((r) => [r.id, r.name])]}
            set={(id) => {
              chooseRoom(id);
              pick("");
              check("");
            }}
          />
        </label>
      )}
      {initial && (
        <small>
          来自 {room?.name} · 需求 #{initial.id}
        </small>
      )}
      <label>
        {task ? "任务名称" : "需求标题"}
        <input
          className="app-input"
          value={draft.title}
          onChange={(e) => edit({ title: e.target.value })}
        />
      </label>
      {initial && (
        <small>
          来自 {room?.name} · 需求 #{initial.id}
        </small>
      )}
      <label>
        {task ? "执行内容" : "需求描述"}
        <textarea
          rows={3}
          value={draft.body}
          onChange={(e) => edit({ body: e.target.value })}
        />
      </label>
      <label>
        验收标准
        <textarea
          rows={2}
          placeholder="待确认，讨论中尚未明确"
          value={draft.criteria}
          onChange={(e) => edit({ criteria: e.target.value })}
        />
      </label>
      <div className="line wrap">
        <label className="grow">
          项目
          <Select
            label="项目"
            options={[["", "选择项目"], ...projects.map((p) => [p])]}
            value={draft.project}
            set={(project) => {
              edit({ project });
              pick("");
              check("");
            }}
          />
        </label>
        {task && (
          <>
            <label className="grow">
              执行人
              <Select
                label="执行人"
                value={owner?.id ?? ""}
                set={(id) => {
                  pick(id);
                  check("");
                }}
                options={
                  eligible.length
                    ? eligible.map((p) => [p.id, p.name])
                    : [["", "暂无可用成员"]]
                }
              />
            </label>
            <label className="grow">
              只读核验
              <Select
                label="只读核验"
                value={review}
                set={check}
                options={[
                  ["", "无需核验"],
                  ...eligible
                    .filter((p) => p.id !== owner?.id)
                    .map((p) => [p.id, p.name]),
                ]}
              />
            </label>
          </>
        )}
      </div>
      {task && room && draft.project && eligible.length !== members.length && (
        <small role="status">
          {eligible.length
            ? "仅显示已关联此项目的群成员。"
            : "当前群没有关联此项目的成员，请更换项目或调整成员的项目设置。"}
        </small>
      )}
      <div className="actions wrap">
        <small className="grow">
          {task
            ? "确认后派给执行人，进度同步到群聊。"
            : "创建后在群中保存需求卡，暂不派单。"}
        </small>
        <button onClick={cancel}>取消</button>
        <button
          className="app-button-primary"
          disabled={!ready}
          onClick={() =>
            create(
              draft,
              task && owner
                ? { owner: owner.id, reviewer: review || undefined }
                : undefined,
            )
          }
        >
          <Check size={15} />
          {task ? "确认派单" : "创建需求"}
        </button>
      </div>
    </div>
  );
}

export function RequirementDetails({
  requirement,
  jobs,
  back,
  task,
  convert,
}: {
  requirement: Requirement;
  jobs: Job[];
  back: () => void;
  task: (job: Job) => void;
  convert: () => void;
}) {
  const linked = jobs.find(
    (job) =>
      job.thread === requirement.thread &&
      job.discussion !== undefined &&
      job.discussion === requirement.discussion,
  );
  return (
    <div className="form">
      <small>
        需求 #{requirement.id} · {requirement.project}
      </small>
      <h1>{requirement.title}</h1>
      <p>{requirement.body}</p>
      <h2>验收标准</h2>
      <p>{requirement.criteria || "待确认"}</p>
      <div className="actions">
        <button onClick={back}>返回群聊</button>
        <button
          className="app-button-primary"
          onClick={() => (linked ? task(linked) : convert())}
        >
          {linked ? "查看关联任务" : "转为任务"}
        </button>
      </div>
    </div>
  );
}
