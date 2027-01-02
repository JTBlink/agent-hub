import { useState } from "react";
import { AppDialog } from "../../../src/components/AppDialog";
import { roster, type Person, type Room } from "./model";
import { PeoplePick } from "./parts";

export function GroupMembers({
  room,
  rooms,
  people,
  initialId,
  close,
  save,
}: {
  room?: Room;
  rooms: Room[];
  people: Person[];
  initialId: string;
  close: () => void;
  save: (room: Room) => void;
}) {
  const [name, rename] = useState(room?.name ?? "");
  const [ids, choose] = useState(room?.ids ?? [initialId]);
  const [query, search] = useState("");
  const groupName =
    name.trim() ||
    ids.map((id) => people.find((p) => p.id === id)?.name).join(" · ");
  const duplicate = rooms.some(
    (r) => r.id !== room?.id && r.name === groupName,
  );
  const visible = people.filter((p) =>
    [p.name, p.role, p.host]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const min = room ? 1 : 2;
  function submit() {
    const next = roster(groupName, ids, room);
    if (!room)
      next.replyTo =
        ids.find((id) =>
          people.some((p) => p.id === id && p.host === "本机"),
        ) ?? next.replyTo;
    save(next);
  }
  return (
    <AppDialog
      title={room ? "管理群成员" : "新建群聊"}
      onClose={close}
      closeLabel="关闭群设置"
      className="group-members"
    >
      <div className="form">
        <label>
          群聊名称
          <input
            className="app-input"
            placeholder={groupName}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {duplicate && <small role="alert">已有同名群聊，请更换名称。</small>}
        <div className="line wrap">
          <h3 className="grow">群成员 · 已选 {ids.length}</h3>
          <input
            className="app-input"
            type="search"
            aria-label="搜索群成员"
            placeholder="搜索 Bot"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {visible.length ? (
          <PeoplePick people={visible} ids={ids} set={choose} />
        ) : (
          <small role="status">没有匹配的 Bot</small>
        )}
        <div className="actions wrap">
          <small className="grow">
            {ids.length < min
              ? "至少选择 " + min + " 位成员"
              : room
                ? "移出本群会保留 Bot 和已有任务。"
                : "仅已关联项目的群成员可以接单。"}
          </small>
          <button onClick={close}>取消</button>
          <button
            className="app-button-primary"
            disabled={ids.length < min || duplicate}
            onClick={submit}
          >
            {room ? "保存" : "创建群聊"}
          </button>
        </div>
      </div>
    </AppDialog>
  );
}
