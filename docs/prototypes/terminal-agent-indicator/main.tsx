// Design prototype: five AI indicators in the same bottom toolbar and settings list.
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Columns2,
  GitMerge,
  Settings2,
  Sparkle,
  Terminal,
  Trash2,
} from "lucide-react";
import codexLogo from "../../../public/agent-icons/codex.svg";
import "./preview.css";

const variants = [
  { id: "A", name: "右上 AI 字标", description: "直接读到 AI，贴在图标右上角。" },
  { id: "B", name: "机器人图形", description: "用机器人轮廓表示，保留原图标。" },
  { id: "C", name: "双色星芒", description: "青紫双星，图形更轻。" },
  { id: "D", name: "渐变短折角", description: "左下和右上两段线，图标中心透明。" },
  { id: "E", name: "行内 AI 字标", description: "图标和字标并排，辨识度最高。" },
] as const;

type Variant = (typeof variants)[number]["id"];
type Surface = "toolbar" | "list";

const samples = [
  { name: "Codex", icon: null, agent: false },
  { name: "合并分支", icon: GitMerge, agent: true },
  { name: "清理缓存", icon: Trash2, agent: true },
  { name: "运行脚本", icon: Terminal, agent: false },
] as const;

const readVariant = () => {
  const value = new URLSearchParams(location.search).get("variant");
  return variants.find(({ id }) => id === value)?.id ?? "A";
};

function ShortcutGlyph({ item, variant }: {
  item: (typeof samples)[number];
  variant: Variant;
}) {
  const Icon = item.icon;
  return (
    <span className={`sample-icon${item.agent ? " is-agent" : ""}`} aria-hidden="true">
      {Icon ? <Icon size={16} /> : <img src={codexLogo} alt="" />}
      {item.agent && (
        <span className={`indicator indicator-${variant}`}>
          {(variant === "A" || variant === "E") && "AI"}
          {variant === "B" && <Bot size={11} strokeWidth={2.2} />}
          {variant === "C" && (
            <>
              <Sparkle size={10} fill="currentColor" strokeWidth={1.2} />
              <Sparkle size={5} fill="currentColor" strokeWidth={1.5} />
            </>
          )}
        </span>
      )}
    </span>
  );
}

function Sample({ variant, surface, dark }: {
  variant: Variant;
  surface: Surface;
  dark: boolean;
}) {
  return (
    <div className={`sample${dark ? " dark" : ""}`}>
      <div className={`sample-${surface}`}>
        {samples.map((item) => (
          <div key={item.name} className="sample-action">
            <ShortcutGlyph item={item} variant={variant} />
            {item.icon && <span>{item.name}</span>}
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
    </div>
  );
}

export function App() {
  const [variant, setVariant] = useState<Variant>(readVariant);
  const [surface, setSurface] = useState<Surface>("toolbar");
  const select = useCallback((id: Variant) => {
    setVariant(id);
    const url = new URL(location.href);
    url.searchParams.set("variant", id);
    history.replaceState(null, "", url);
  }, []);
  const step = useCallback((direction: number) => {
    const index = variants.findIndex(({ id }) => id === variant);
    select(variants[(index + direction + variants.length) % variants.length].id);
  }, [select, variant]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest("textarea, input, [contenteditable]"))
      )
        return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        step(event.key === "ArrowLeft" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);
  const current = variants.find(({ id }) => id === variant)!;
  return (
    <main>
      <header className="comparison-header">
        <div>
          <h1>工具栏 AI 标识</h1>
          <p>合并分支和清理缓存由 AI 驱动，运行脚本是普通 Shell 命令。</p>
        </div>
        <div className="surface-switch" role="group" aria-label="预览位置">
          <button type="button" aria-pressed={surface === "toolbar"} onClick={() => setSurface("toolbar")}>底部工具栏</button>
          <button type="button" aria-pressed={surface === "list"} onClick={() => setSurface("list")}>设置列表</button>
        </div>
      </header>
      <div className="comparison">
        <div className="comparison-columns" aria-hidden="true">
          <span>方案</span><span>深色</span><span>浅色</span>
        </div>
        {variants.map(({ id, name, description }) => (
          <section key={id} className="comparison-row" data-variant={id} data-selected={variant === id} aria-label={name}>
            <button className="variant-choice" type="button" aria-pressed={variant === id} onClick={() => select(id)}>
              <span className="variant-id">{id}</span>
              <span><strong>{name}</strong><small>{description}</small></span>
            </button>
            <Sample variant={id} surface={surface} dark />
            <Sample variant={id} surface={surface} dark={false} />
          </section>
        ))}
      </div>
      <nav className="variant-switcher" aria-label="切换方案">
        <button type="button" aria-label="上一个方案" onClick={() => step(-1)}><ChevronLeft size={16} /></button>
        <span aria-live="polite">{current.id} · {current.name}</span>
        <button type="button" aria-label="下一个方案" onClick={() => step(1)}><ChevronRight size={16} /></button>
      </nav>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
