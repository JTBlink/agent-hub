// Design preview for the selected toolbar indicator, rendered with demo entries.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ClipboardPaste, Columns2, Settings2 } from "lucide-react";
import { TerminalShortcutIcon } from "../../../src/components/terminal/TerminalShortcutIcon";
import type { ToolbarEntry } from "../../../src/lib/terminalToolbar";
import "./preview.css";

type Surface = "toolbar" | "list";

const samples: readonly ToolbarEntry[] = [
  {
    id: "codex",
    icon: "agent",
    action: "agent",
    agent: "codex",
    label: "Codex",
    visible: true,
  },
  {
    id: "merge",
    icon: "merge",
    action: "agent",
    agent: "codex",
    label: "合并分支",
    visible: true,
  },
  {
    id: "cleanup",
    icon: "cleanup",
    action: "agent",
    agent: "codex",
    label: "清理缓存",
    visible: true,
  },
  {
    id: "script",
    icon: "terminal",
    action: "command",
    label: "运行脚本",
    visible: true,
  },
];

function Sample({ surface, dark }: { surface: Surface; dark: boolean }) {
  return (
    <section className={dark ? "dark" : undefined}>
      <h2>{dark ? "深色" : "浅色"}</h2>
      <div className={`sample sample-${surface}`}>
        {samples.map((item) => (
          <div key={item.id} className="sample-action">
            <span className="sample-glyph">
              <TerminalShortcutIcon entry={item} markAgent />
            </span>
            {(surface === "list" || item.icon !== "agent") && (
              <span>
                {item.label}
                {surface === "list" && (
                  <small>
                    {item.action === "agent" ? "Codex" : "终端命令"}
                  </small>
                )}
              </span>
            )}
          </div>
        ))}
        {surface === "toolbar" && (
          <div className="sample-operations" aria-hidden="true">
            <Columns2 size={15} />
            <ClipboardPaste size={15} />
            <Settings2 size={15} />
          </div>
        )}
      </div>
    </section>
  );
}

export function App() {
  const [surface, setSurface] = useState<Surface>("toolbar");
  return (
    <main>
      <header className="preview-header">
        <div>
          <h1>工具栏 AI 标识</h1>
          <p>合并分支和清理缓存使用双色星芒。运行脚本是普通 Shell 命令。</p>
        </div>
        <div className="surface-switch" role="group" aria-label="预览位置">
          <button
            type="button"
            aria-pressed={surface === "toolbar"}
            onClick={() => setSurface("toolbar")}
          >
            底部工具栏
          </button>
          <button
            type="button"
            aria-pressed={surface === "list"}
            onClick={() => setSurface("list")}
          >
            设置列表
          </button>
        </div>
      </header>
      <div className="theme-previews">
        <Sample surface={surface} dark />
        <Sample surface={surface} dark={false} />
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
