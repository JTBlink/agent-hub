import { useState } from "react";
import { ClipboardList, PlusCircle, Sparkles, FileText } from "lucide-react";
import {
  discussion as messages,
  type Job,
  type Chat,
  type Room,
} from "./model";
import type { Requirement, Kind } from "./Conclusion";
import { TaskLine } from "./parts";

export function GroupBar({
  room,
  chat,
  jobs,
  assign,
  convert,
  openJob,
  requirements,
  requirement,
}: {
  room: Room;
  chat: Chat;
  jobs: Job[];
  assign: () => void;
  convert: (kind: Kind) => void;
  openJob: (job: Job) => void;
  requirements: Requirement[];
  requirement: (r: Requirement) => void;
}) {
  const [expanded, toggle] = useState(false);
  const tasks = jobs.filter((j) => j.roomId === room.id);
  const notes = requirements.filter((r) => r.roomId === room.id);
  const discussion = messages(chat).length;
  const existing = tasks.find(
    (j) => j.thread === chat.id && j.discussion === discussion,
  );
  const brief = notes.find(
    (r) => r.thread === chat.id && r.discussion === discussion,
  );
  return (
    <>
      <div className="group-bar">
        <button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
          <ClipboardList size={14} />
          群任务 · {tasks.length}
        </button>
        <button onClick={assign}>
          <PlusCircle size={14} />
          分派任务
        </button>
        <span className="grow" />
        <button
          className="convert"
          disabled={!discussion}
          title={
            brief ? "已转换，查看原需求" : "自动总结当前群聊，生成需求草稿"
          }
          onClick={() => (brief ? requirement(brief) : convert("requirement"))}
        >
          {brief ? <FileText size={14} /> : <Sparkles size={14} />}
          {brief ? "查看需求" : "转需求"}
        </button>
        <button
          className="convert"
          disabled={!discussion}
          title={
            existing ? "已转换，查看原任务" : "自动总结当前群聊，生成任务草稿"
          }
          onClick={() => (existing ? openJob(existing) : convert("task"))}
        >
          {existing ? <ClipboardList size={14} /> : <Sparkles size={14} />}
          {existing ? "查看任务" : "转任务"}
        </button>
      </div>
      {expanded && (
        <div className="group-jobs">
          {tasks.map((job) => (
            <TaskLine
              job={job}
              key={job.id}
              compact
              open={() => openJob(job)}
            />
          ))}
          {!tasks.length && <small>当前群还没有任务</small>}
          {notes.map((r) => (
            <button
              className="thread"
              key={r.id}
              onClick={() => requirement(r)}
            >
              <FileText size={14} />
              <small>需求 #{r.id}</small>
              <span className="grow">{r.title}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
