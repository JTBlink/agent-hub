import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Monitor,
  Plus,
  Check,
} from "lucide-react";
import { HerdrWorkspaceRow } from "../../../src/features/herdr/components/HerdrWorkspaceRow";
import { IconButton } from "./parts";
import { projects } from "./model";

const folders = [
  { name: "agent-flow", rows: ["agent-hub", "agent-flow", "desktop"] },
  { name: "设计工具", rows: ["icons", "preview-kit"] },
  { name: "文档", rows: ["guide", "notes"] },
];

export function WorkspaceList({
  active,
  open,
}: {
  active?: string;
  open: (project: string) => void;
}) {
  const [folded, fold] = useState<string[]>(["设计工具"]);
  const [extra, add] = useState<string[]>([]);
  const [creating, create] = useState(false);
  const [name, rename] = useState("");
  const valid =
    !!name.trim() &&
    ![...folders.flatMap((f) => f.rows), ...extra].includes(name.trim());
  const toggle = (id: string) =>
    fold((list) =>
      list.includes(id) ? list.filter((key) => key !== id) : [...list, id],
    );
  function heading(
    id: string,
    label: string,
    icon?: React.ReactNode,
    count?: number,
  ) {
    const Arrow = folded.includes(id) ? ChevronRight : ChevronDown;
    return (
      <button
        type="button"
        aria-expanded={!folded.includes(id)}
        className="ws-heading grow"
        onClick={() => toggle(id)}
      >
        <Arrow size={13} />
        {icon}
        <span>{label}</span>
        {count !== undefined && <small>{count}</small>}
      </button>
    );
  }
  function row(label: string) {
    const index = projects.indexOf(label);
    return (
      <HerdrWorkspaceRow
        key={label}
        workspace={{
          workspace_id: "hc:space/" + label,
          label,
          active_tab_id: label,
          directory: "~/projects/" + label,
          branch: label === "notes" ? "docs/sidebar" : "main",
          ahead: index === 0 ? 2 : 0,
          behind: index === 2 ? 3 : 0,
        }}
        selected={label === active}
        disabled={false}
        onOpen={() => open(label)}
      />
    );
  }
  return (
    <section className="ws-projects" aria-label="工作空间">
      <header className="line">
        {heading("workspace", "工作空间")}
        <IconButton
          title="添加工作空间"
          onClick={() => {
            create(!creating);
            fold((old) =>
              old.filter((id) => id !== "workspace" && id !== "local"),
            );
          }}
        >
          <Plus />
        </IconButton>
      </header>
      {!folded.includes("workspace") && (
        <div className="ws-tree">
          {creating && (
            <form
              className="line search"
              onSubmit={(event) => {
                event.preventDefault();
                if (valid) {
                  add([...extra, name.trim()]);
                  rename("");
                  create(false);
                }
              }}
            >
              <input
                autoFocus
                aria-label="工作空间名称"
                placeholder="工作空间名称"
                className="grow"
                value={name}
                onChange={(event) => rename(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") create(false);
                }}
              />
              <button disabled={!valid} aria-label="确认添加">
                <Check size={15} />
              </button>
            </form>
          )}
          <div className="line ws-host">
            {heading("local", "本机 · Studio", <Monitor size={15} />)}
            <span
              className="ws-online"
              title="已连接"
              role="img"
              aria-label="已连接"
            />
          </div>
          {!folded.includes("local") && (
            <div className="ws-folders">
              {extra.map(row)}
              {folders.map(({ name, rows }) => (
                <div key={name}>
                  {heading(
                    name,
                    name,
                    folded.includes(name) ? (
                      <Folder size={14} />
                    ) : (
                      <FolderOpen size={14} />
                    ),
                    rows.length,
                  )}
                  {!folded.includes(name) && (
                    <div className="ws-children">{rows.map(row)}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
