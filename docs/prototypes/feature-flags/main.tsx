import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronRight,
  Moon,
  PanelLeft,
  RotateCcw,
  Search,
  Sun,
  X,
} from "lucide-react";
import { EntryLabel, FlagRow } from "./FlagRows";
import {
  bottomEntries,
  flags,
  groups,
  isEnabled,
  primaryEntries,
  type Overrides,
} from "./flags";
import brand from "../../../src-tauri/icons/128x128.png";
import "@vscode/codicons/dist/codicon.css";
import "./prototype.css";

const initialDark =
  new URLSearchParams(location.search).get("theme") !== "light";
document.documentElement.classList.toggle("dark", initialDark);

const filters = {
  all: "全部",
  ...groups,
  changed: "已修改",
};
type Filter = keyof typeof filters;

function SidebarPreview({ overrides }: { overrides: Overrides }) {
  const visible = primaryEntries.filter((entry) => isEnabled(entry, overrides));
  return (
    <aside
      className="sidebar-preview app-panel-muted"
      aria-labelledby="preview-label"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <h2
          id="preview-label"
          className="flex items-center gap-2 text-sm font-semibold"
        >
          <PanelLeft size={15} aria-hidden="true" />
          侧边栏预览
        </h2>
        <span role="status" className="text-xs tabular-nums text-muted">
          {visible.length + bottomEntries.length} 项显示
        </span>
      </div>
      {[visible, bottomEntries].map((entries, index) => (
        <ul key={index} className="preview-entries">
          {entries.map((entry) => (
            <li key={entry.id} title={entry.name} className="preview-entry">
              <EntryLabel entry={entry} />
            </li>
          ))}
        </ul>
      ))}
    </aside>
  );
}

export function FeatureFlagsPrototype() {
  const [dark, setDark] = useState(initialDark);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [overrides, setOverrides] = useState<Overrides>({});
  const [notice, setNotice] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const changed = Object.keys(overrides).length;
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = flags.filter((flag) => {
    const id = flag.group === "sidebar" ? `#sidebar-${flag.id}` : `#${flag.id}`;
    const haystack = `${flag.name} ${id} ${flag.description}`.toLowerCase();
    const included =
      filter === "all" ||
      flag.group === filter ||
      (filter === "changed" && overrides[flag.id] !== undefined);
    return included && terms.every((term) => haystack.includes(term));
  });

  function select(id: string, name: string, choice: string) {
    setOverrides((current) => {
      const next = { ...current };
      if (choice === "on" || choice === "off") next[id] = choice;
      else delete next[id];
      return next;
    });
    setNotice(
      choice === "default" ? `${name}已恢复默认设置` : `${name}设置已更新`,
    );
  }

  function clearQuery() {
    setQuery("");
    searchInput.current?.focus();
  }

  return (
    <>
      <header className="prototype-bar">
        <div className="flex items-center gap-2 font-semibold">
          <img src={brand} className="size-6" alt="" />
          AgentHub
        </div>
        <ChevronRight size={14} className="text-muted" aria-hidden="true" />
        <span className="text-secondary">设置</span>
        <span className="ml-auto text-xs text-muted">交互原型</span>
        <button
          className="app-button-ghost"
          type="button"
          aria-label={dark ? "切换浅色主题" : "切换深色主题"}
          onClick={() => {
            document.documentElement.classList.toggle("dark", !dark);
            setDark(!dark);
          }}
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </header>
      <main className="flags-page">
        <header className="flags-heading">
          <div>
            <h1 className="text-2xl font-semibold leading-tight">功能配置</h1>
            <p className="mt-2 text-sm leading-6 text-secondary">
              选择在侧边栏显示的入口，或启用实验性功能。
            </p>
            <code className="flags-address">agent-hub://flags</code>
          </div>
          <button
            type="button"
            className="app-button-secondary min-h-8 self-start focus-visible:ring-2 focus-visible:ring-accent"
            disabled={changed === 0}
            onClick={() => {
              setOverrides({});
              setNotice("已恢复全部默认设置");
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            恢复全部默认
          </button>
        </header>
        <div className="flags-layout">
          <div className="min-w-0">
            <div className="flags-toolbar">
              <div className="flag-search">
                <Search
                  size={17}
                  className="pointer-events-none absolute left-3 text-muted"
                  aria-hidden="true"
                />
                <input
                  ref={searchInput}
                  type="search"
                  className="app-input h-10 w-full pl-9 pr-10"
                  aria-label="搜索功能"
                  placeholder="搜索名称、标识或描述"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") clearQuery();
                  }}
                />
                {query && (
                  <button
                    type="button"
                    className="app-button-ghost absolute right-1.5"
                    aria-label="清空搜索"
                    onClick={clearQuery}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="flag-filters" role="group" aria-label="筛选功能">
                {(Object.keys(filters) as Filter[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                  >
                    {filters[key]}
                    {key === "changed" && ` ${changed}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="sr-only" role="status">
              {notice}
            </div>
            {Object.entries(groups).map(([key, label]) => {
              const rows = results.filter((flag) => flag.group === key);
              if (!rows.length) return null;
              return (
                <section
                  key={key}
                  className="flag-group"
                  aria-labelledby={`group-${key}`}
                >
                  <header className="mb-2.5">
                    <h2 id={`group-${key}`} className="font-semibold">
                      {label}
                    </h2>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      {key === "sidebar"
                        ? "只调整导航入口，功能仍可从其他入口访问。"
                        : "启用后即可使用。AI Native 默认停用。"}
                    </p>
                  </header>
                  <ul className="app-panel">
                    {rows.map((flag) => (
                      <FlagRow
                        key={flag.id}
                        flag={flag}
                        overrides={overrides}
                        onSelect={(choice) =>
                          select(flag.id, flag.name, choice)
                        }
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
            {results.length === 0 && (
              <div className="app-panel mt-4 p-6 text-center">
                <p className="text-sm font-medium">
                  {terms.length ? "没有匹配的功能" : "暂无已修改的功能"}
                </p>
                <button
                  type="button"
                  className="app-button-ghost mt-2"
                  onClick={() => {
                    setFilter("all");
                    clearQuery();
                  }}
                >
                  查看全部功能
                </button>
              </div>
            )}
          </div>
          <SidebarPreview overrides={overrides} />
        </div>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<FeatureFlagsPrototype />);
