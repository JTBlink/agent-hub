import { ShortcutIcon } from "./ShortcutIcon";
import { ToolbarBackupPreview } from "./ToolbarBackupPreview";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  GripVertical,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { AppDialog } from "../../../src/components/AppDialog";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { ToggleSwitch } from "../../../src/components/ToggleSwitch";
import {
  AVAILABLE,
  ICONS,
  initialShortcuts,
  type Shortcut,
} from "./toolbarData";

export function ToolbarEditor({
  items,
  labels,
  onClose,
  onSave,
}: {
  items: Shortcut[];
  labels: boolean;
  onClose: () => void;
  onSave: (items: Shortcut[], labels: boolean) => void;
}) {
  const [draft, setDraft] = useState(() => items.map((item) => ({ ...item })));
  const [showLabels, setShowLabels] = useState(labels);
  const [selected, setSelected] = useState(items[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const active = draft.find((item) => item.id === selected);
  const [manage, setManage] = useState(false);
  const [schemeName, setSchemeName] = useState("");
  const [schemes, setSchemes] = useState<
    Record<string, { id: string; name: string }[]>
  >({});
  const candidates = AVAILABLE.filter(
    (item) =>
      (item.agent || !draft.some((existing) => existing.id === item.id)) &&
      (item.label + item.description)
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const addShortcut = (source: Shortcut) => {
    let index = 2;
    let id = source.id;
    while (draft.some((item) => item.id === id)) id = `${source.id}-${index++}`;
    const repeated =
      source.agent && draft.some((item) => item.agent === source.agent);
    setDraft([
      ...draft,
      {
        ...source,
        id,
        label: repeated ? `${source.label} 新入口` : source.label,
      },
    ]);
    setSelected(id);
  };
  const update = (changes: Partial<Shortcut>) =>
    setDraft(
      draft.map((item) =>
        item.id === selected ? { ...item, ...changes } : item,
      ),
    );
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.length) return;
    const next = [...draft];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setDraft(next);
  };
  return (
    <AppDialog
      title="自定义工具栏"
      className="toolbar-editor !max-w-4xl !max-h-[calc(92vh/var(--app-scale))]"
      onClose={onClose}
    >
      <p className="editor-subtitle">
        同一个 Agent 可以添加多个入口，分别绑定启动方案。拖动调整顺序。
      </p>
      <div className="toolbar-preview" aria-label="工具栏即时预览">
        <span className="preview-caption">预览</span>
        {draft
          .filter((item) => item.visible)
          .map((item) => (
            <span className="preview-shortcut" key={item.id}>
              <ShortcutIcon item={item} />
              {showLabels && item.label}
            </span>
          ))}
        {!draft.some((item) => item.visible) && (
          <span className="text-muted">暂未显示快捷项</span>
        )}
      </div>
      <div className="editor-columns">
        <section className="shortcut-list-section">
          <div className="section-heading">
            <h3>工具栏中的操作</h3>
            <span>{draft.filter((item) => item.visible).length} 项显示</span>
          </div>
          <div className="shortcut-list" aria-label="快捷项顺序">
            {draft.map((item, index) => (
              <div
                key={item.id}
                draggable
                onDragStart={() => setDragging(item.id)}
                onDragEnd={() => setDragging(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragging)
                    move(
                      draft.findIndex((entry) => entry.id === dragging),
                      index,
                    );
                  setDragging(null);
                }}
                className={`shortcut-row ${selected === item.id ? "selected" : ""}`}
              >
                <GripVertical
                  size={14}
                  className="drag-handle"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  className="shortcut-select"
                  onClick={() => setSelected(item.id)}
                  aria-pressed={selected === item.id}
                >
                  <ShortcutIcon item={item} />
                  <span>{item.label}</span>
                </button>
                <button
                  type="button"
                  className="icon-button row-reorder"
                  aria-label={`上移${item.label}`}
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  className="icon-button row-reorder"
                  aria-label={`下移${item.label}`}
                  disabled={index === draft.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <ArrowDown size={13} />
                </button>
                <ToggleSwitch
                  checked={item.visible}
                  title={`显示${item.label}`}
                  onChange={() =>
                    setDraft(
                      draft.map((entry) =>
                        entry.id === item.id
                          ? { ...entry, visible: !entry.visible }
                          : entry,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>
          <div className="section-heading add-heading">
            <h3>添加操作</h3>
          </div>
          <label className="search-field">
            <Search size={14} />
            <input
              aria-label="搜索可添加操作"
              placeholder="搜索 Agent 或操作…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="available-list">
            {candidates.map((item) => (
              <button
                type="button"
                className="available-item"
                key={item.id}
                onClick={() => addShortcut(item)}
                aria-label={`添加${item.label}入口`}
              >
                <ShortcutIcon item={item} />
                <span>{item.label}</span>
                <Plus size={14} />
              </button>
            ))}
            {!candidates.length && (
              <p className="empty-candidates">
                {query ? "没有匹配的操作" : "所有操作都已添加"}
              </p>
            )}
          </div>
        </section>
        <section className="shortcut-details" aria-label="快捷项设置">
          {active ? (
            <>
              <div className="details-heading">
                <span className="details-icon">
                  <ShortcutIcon item={active} size={23} />
                </span>
                <div>
                  <h3>{active.label}</h3>
                  <p>{active.description}</p>
                </div>
              </div>
              <label className="editor-field">
                显示名称
                <input
                  value={active.label}
                  maxLength={24}
                  onChange={(event) => update({ label: event.target.value })}
                />
              </label>
              <fieldset className="icon-picker">
                <legend>工具栏图标</legend>
                <div>
                  {active.agent && (
                    <button
                      type="button"
                      aria-label="使用 Agent 图标"
                      aria-pressed={active.icon === "agent"}
                      onClick={() => update({ icon: "agent" })}
                    >
                      <ShortcutIcon item={{ ...active, icon: "agent" }} />
                    </button>
                  )}
                  {Object.entries(ICONS).map(([name, Icon]) => (
                    <button
                      type="button"
                      key={name}
                      aria-label={`使用${name}图标`}
                      aria-pressed={active.icon === name}
                      onClick={() => update({ icon: name })}
                    >
                      <Icon size={17} />
                    </button>
                  ))}
                </div>
              </fieldset>
              {active.agent && (
                <>
                  <label className="editor-field">
                    启动位置
                    <ThemedSelect
                      aria-label="启动位置"
                      value={active.target}
                      onChange={(event) =>
                        update({ target: event.target.value })
                      }
                    >
                      <option value="herdr">Herdr · 新标签页</option>
                      <option value="embedded">内嵌终端 · 新标签页</option>
                    </ThemedSelect>
                  </label>
                  <label className="editor-field">
                    <span className="flex items-center justify-between">
                      启动方案
                      <button
                        type="button"
                        className="text-accent"
                        onClick={() => setManage(true)}
                      >
                        管理启动方案
                      </button>
                    </span>
                    <ThemedSelect
                      aria-label="启动方案"
                      value={active.scheme}
                      onChange={(event) =>
                        update({
                          scheme: event.target.value,
                          schemeName: schemes[active.agent!]?.find(
                            ({ id }) => id === event.target.value,
                          )?.name,
                        })
                      }
                    >
                      <option value="default">跟随默认方案</option>
                      <option value="review">代码审查</option>
                      {schemes[active.agent]?.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </ThemedSelect>
                  </label>
                  <p className="field-hint">
                    复用 Agent 设置中的方案，默认方案变化后自动跟随。
                  </p>
                </>
              )}
              <div className="context-note">
                <Check size={14} />
                <span>
                  {active.agent || active.id === "terminal"
                    ? "始终在当前项目目录启动"
                    : "应用于当前激活的终端面板"}
                </span>
              </div>
              {active.agent && (
                <button
                  type="button"
                  className="duplicate-shortcut"
                  onClick={() => addShortcut(active)}
                >
                  <Copy size={14} />
                  复制为另一个启动入口
                </button>
              )}
              <button
                type="button"
                className="remove-shortcut"
                onClick={() => {
                  const next = draft.filter((item) => item.id !== active.id);
                  setDraft(next);
                  setSelected(next[0]?.id ?? "");
                }}
              >
                <Trash2 size={14} />
                从工具栏移除
              </button>
            </>
          ) : (
            <p className="empty-candidates">从左侧添加一个常用操作。</p>
          )}
        </section>
      </div>
      {manage && active?.agent && (
        <AppDialog
          title="管理启动方案 · 交互预览"
          onClose={() => setManage(false)}
        >
          <label className="editor-field">
            新方案名称
            <input
              value={schemeName}
              onChange={(event) => setSchemeName(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="app-button-primary"
            disabled={!schemeName.trim()}
            onClick={() => {
              const agent = active.agent!;
              const id = crypto.randomUUID();
              setSchemes({
                ...schemes,
                [agent]: [
                  ...(schemes[agent] ?? []),
                  { id, name: schemeName.trim() },
                ],
              });
              update({ scheme: id, schemeName: schemeName.trim() });
              setSchemeName("");
              setManage(false);
            }}
          >
            添加并选用
          </button>
        </AppDialog>
      )}
      <ToolbarBackupPreview />
      <div className="editor-footer">
        <button
          type="button"
          className="app-button-ghost"
          onClick={() => {
            setDraft(initialShortcuts());
            setSelected("codex");
            setShowLabels(true);
          }}
        >
          恢复默认
        </button>
        <label className="labels-switch">
          <ToggleSwitch
            checked={showLabels}
            title="显示快捷项名称"
            onChange={() => setShowLabels(!showLabels)}
          />
          显示名称
        </label>
        <button
          type="button"
          className="app-button-secondary"
          onClick={onClose}
        >
          取消
        </button>
        <button
          type="button"
          className="app-button-primary"
          onClick={() =>
            onSave(
              draft.map((item) => ({
                ...item,
                label:
                  item.label.trim() ||
                  AVAILABLE.find((entry) =>
                    item.agent
                      ? entry.agent === item.agent
                      : entry.id === item.id,
                  )?.label ||
                  item.id,
              })),
              showLabels,
            )
          }
        >
          保存
        </button>
      </div>
    </AppDialog>
  );
}
