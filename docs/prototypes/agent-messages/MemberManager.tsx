import { useState } from "react";
import { Plus, Search, Settings2, MessageSquareText } from "lucide-react";
import { Face, IconButton } from "./parts";
import type { Person } from "./model";

export function MemberManager({
  people,
  member,
  open,
}: {
  people: Person[];
  member: (p?: Person) => void;
  open: (id: string) => void;
}) {
  const [query, search] = useState("");
  const text = query.trim().toLowerCase();
  const entries = people.filter((item) =>
    [item.name, item.role, item.host, item.tool, ...item.projects]
      .join(" ")
      .toLowerCase()
      .includes(text),
  );
  return (
    <div className="manager">
      <div className="line wrap">
        <h2 className="grow">全部 Bot · {people.length}</h2>
        <button className="app-button-primary" onClick={() => member()}>
          <Plus size={15} />
          新建 Bot
        </button>
      </div>
      <div className="manager-search line">
        <Search size={15} />
        <input
          type="search"
          className="grow"
          aria-label="搜索成员"
          value={query}
          placeholder="搜索名称、职责、机器、工具或项目"
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="manager-list">
        <div className="member-line headings">
          <span>Bot 与职责</span>
          <span>执行环境</span>
          <span>关联项目</span>
          <span>操作</span>
        </div>
        {entries.map((item) => (
          <div className="member-line" key={item.id}>
            <button className="line member-name" onClick={() => member(item)}>
              <Face kind="person" />
              <span className="grow">
                <b>{item.name}</b>
                <small title={item.role}>{item.role || "未填写职责"}</small>
              </span>
            </button>
            <div>
              {item.tool}
              <small>{item.host}</small>
            </div>
            <div title={item.projects.join("、")}>
              {item.projects.length} 个项目
            </div>
            <div className="line">
              <IconButton
                title={"打开 " + item.name}
                onClick={() => open(item.id)}
              >
                <MessageSquareText />
              </IconButton>
              <button
                className="subtle line"
                onClick={() => member(item)}
                aria-label={"编辑 " + item.name}
              >
                <Settings2 size={14} />
                编辑
              </button>
            </div>
          </div>
        ))}
        {!entries.length && (
          <p role="status" className="soft">
            没有匹配结果
          </p>
        )}
      </div>
    </div>
  );
}
