import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { AgentPage } from "./AgentPage";
import { Avatar } from "./AgentProfile";
import { available, hosts, type Member } from "./agentData";
import {
  replyMode,
  summary,
  type Post,
  type ResultLink,
  type Room,
} from "./groupData";

export function GroupEditor({
  people,
  rooms,
  room,
  save,
  close,
}: {
  people: Member[];
  rooms: Room[];
  room?: Room;
  save: (room: Room) => void;
  close: () => void;
}) {
  const [name, rename] = useState(room?.name ?? "");
  const [ids, select] = useState(room?.ids ?? []);
  const suggestion =
    ids
      .map((id) => people.find((m) => m.id === id)?.name)
      .slice(0, 2)
      .join("、") + (ids.length > 2 ? " 等 " + ids.length + " 人" : "");
  const roomName = name.trim() || suggestion;
  const duplicate = rooms.some(
    (r) => r.id !== room?.id && r.name.toLowerCase() === roomName.toLowerCase(),
  );
  const valid = !!roomName && !duplicate && ids.length >= (room ? 1 : 2);
  return (
    <AgentPage title={room ? "群聊设置" : "新建群聊"} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            save({
              id: room?.id ?? crypto.randomUUID(),
              ids,
              name: roomName,
              replyTo: room
                ? replyMode(ids, room.replyTo)
                : (ids.find((id) =>
                    people.some((m) => m.id === id && m.host === 0),
                  ) ?? replyMode(ids)),
              posts: room?.posts ?? [],
              draft: room?.draft ?? "",
            });
        }}
      >
        <label>
          群聊名称（可选）
          <input
            maxLength={64}
            className="app-input"
            placeholder={suggestion || "默认使用成员名称"}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {duplicate && <p role="alert">群聊名称已存在</p>}
        <div className="line">
          <b className="grow">选择成员 · {ids.length}</b>
          <small>{room ? "至少保留 1 位 Agent" : "至少选择 2 位 Agent"}</small>
        </div>
        <div className="gc-picker">
          {people.map((m) => (
            <button
              key={m.id}
              type="button"
              className="ag-choice line"
              aria-pressed={ids.includes(m.id)}
              onClick={() =>
                select(
                  ids.includes(m.id)
                    ? ids.filter((id) => id !== m.id)
                    : [...ids, m.id],
                )
              }
            >
              <Avatar person={m} />
              <span className="grow">
                <b>{m.name}</b>
                <small>
                  {hosts[m.host]} · {m.tool}
                </small>
              </span>
              {ids.includes(m.id) ? <Check size={16} /> : <Plus size={16} />}
            </button>
          ))}
        </div>
        <small>
          {!room
            ? "建群不会唤醒成员，默认由第一位选中的成员回复，混合群优先选本机成员。"
            : replyMode(ids, room.replyTo) !== room.replyTo
              ? "移除默认回复成员后，将恢复为仅被 @ 时回复。"
              : "调整成员不改变小队归属，历史消息会保留。"}
        </small>
        <button className="app-button-primary" disabled={!valid}>
          {room ? "保存群聊" : "创建群聊"}
        </button>
      </form>
    </AgentPage>
  );
}

export type GroupAction = ResultLink["kind"] | "接力";
export function GroupActionPage({
  action,
  post,
  room,
  group,
  close,
  submit,
}: {
  action: GroupAction;
  post?: Post;
  room: Room;
  group: Member[];
  close: () => void;
  submit: (owner: Member, title: string, body: string) => void;
}) {
  const author = post?.author;
  const options = group.filter((m) => m.id !== author?.id);
  const [target, pick] = useState(options.find(available)?.id ?? options[0].id);
  const owner = options.find((m) => m.id === target)!;
  const handoff = action === "接力";
  const name =
    action === "工单"
      ? "转为工单"
      : action === "工作流"
        ? "转为工作流"
        : handoff
          ? "交给其他成员"
          : "分派任务";
  const [title, rename] = useState(
    room.name + " · " + (action === "工作流" ? "协作流程" : "讨论跟进"),
  );
  const [body, edit] = useState(post?.text ?? summary(room));
  const needsOnline = handoff || action === "任务";
  const valid =
    body.trim() &&
    (handoff || title.trim()) &&
    (!needsOnline || available(owner));
  const field = handoff
    ? "接力成员"
    : action === "工单"
      ? "工单负责人"
      : "执行成员";
  return (
    <AgentPage title={name} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) submit(owner, title.trim(), body.trim());
        }}
      >
        {author && <p>由 {author.name} 发送，接力只在当前群内进行。</p>}
        {!handoff && (
          <label>
            {action === "工作流" ? "工作流名称" : action + "标题"}
            <input
              required
              className="app-input"
              maxLength={60}
              value={title}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
        )}
        <label>
          {handoff ? "交接说明" : "讨论摘要"}
          <textarea
            required
            rows={5}
            value={body}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <div>
          {field}
          <ThemedSelect
            aria-label={field}
            value={target}
            onChange={(e) => pick(e.target.value)}
            className="app-input w-full"
          >
            {options.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {hosts[m.host]}
              </option>
            ))}
          </ThemedSelect>
        </div>
        <small>
          {needsOnline && !available(owner)
            ? "成员离线，请选择在线成员。"
            : {
                任务: "将模拟接单，进度和结果保留在群聊与成员任务中。",
                接力: "接收方只回复一次，不会继续自动点名或启动任务。",
                工单: "进入现有工单看板的待分诊列，不写入外部系统。",
                工作流: "生成手动触发的草稿，进入画布后可继续编辑。",
              }[action]}
        </small>
        <button className="app-button-primary" disabled={!valid}>
          {
            {
              接力: "确认接力",
              任务: "确认分派",
              工单: "创建工单",
              工作流: "创建工作流草稿",
            }[action]
          }
        </button>
      </form>
    </AgentPage>
  );
}
