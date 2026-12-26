import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import {
  Settings2,
  ScanLine,
  Command,
  ChevronDown,
  Keyboard,
} from "lucide-react";
import { QuickShot } from "../../../src/features/quickShot/editor/QuickShot";
import { ShortcutSettings } from "../../../src/features/quickShot/ShortcutSettings";
import {
  defaults,
  chord,
  shortcutLabel,
} from "../../../src/features/quickShot/model";

import zh from "../../../src/i18n/zh.json";
import fleet from "../../images/fleet.png";
import icon from "../../../src-tauri/icons/tray-template.svg";
import { desktop } from "./drawing";
import "../../../src/index.css";
import "./style.css";

const i18n = createInstance();
await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
const img = new Image();
img.src = fleet;
await img.decode();
document.documentElement.classList.toggle(
  "dark",
  new URLSearchParams(location.search).get("theme") !== "light",
);
const bindings = new Map();
const initial = new URLSearchParams(location.search).get("view") ?? "preview";
function Demo() {
  const [page, show] = useState(initial);
  const [system, change] = useState("macOS");
  const [remote, activate] = useState(false);
  const [installed, install] = useState(true);
  const [menu, open] = useState(false);
  const [saved, setSaved] = useState("");
  const [size, resize] = useState([innerWidth, innerHeight]);
  const device = remote ? "被控电脑 · build-01" : "本机";
  const id = device + system,
    mac = system === "macOS",
    ready = !remote || installed;
  const prefs = bindings.get(id) ?? defaults(mac);
  const frame = useMemo(() => desktop(img, ...size, remote), [size, remote]);
  const background = useRef(null);
  const active = page === "preview" || page === "shot";
  const go = (next) => {
    open(false);
    show(next);
  };
  useLayoutEffect(() => {
    if (!active) background.current?.replaceChildren(frame);
  }, [frame, active]);
  const service = {
    changed: async () => () => {},
    start: async () => go("shot"),
    close: async () => go("idle"),
    read: async () => ({ available: true, settings: prefs }),
    save: async (settings) => {
      bindings.set(id, settings);
      return { settings, available: true };
    },
    export: async (data, action) => {
      const url = URL.createObjectURL(new Blob([data], { type: "image/png" }));
      if (!remote && action === "copy")
        await navigator.clipboard.write([
          new ClipboardItem({
            "image/png": new Blob([data], { type: "image/png" }),
          }),
        ]);
      if (!remote && action === "save") {
        const a = document.createElement("a");
        a.href = url;
        a.download = "Screenshot.png";
        a.click();
      }
      setSaved(url);
      return remote ? "build-01 · 图片/AgentHub（模拟）" : "下载目录";
    },
    pin: async () => {},
    drag: async () => {},

    extension: {
      label: "Agent",
      title: "预览 Agent 附件",
      run: async (data) => {
        await service.export(data, "preview");
      },
    },
  };
  useEffect(() => {
    function key(e) {
      if (e.defaultPrevented || active || e.isComposing || e.repeat) return;
      if (e.key === "Escape") {
        go("idle");
        return;
      }
      if (!ready || page === "settings") return;
      if (prefs.capture && chord(e) === prefs.capture) {
        e.preventDefault();
        go("shot");
      } else if ((mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey) {
        if (e.code === "KeyK") {
          e.preventDefault();
          open(true);
        }
        if (e.code === "Comma") {
          e.preventDefault();
          go("settings");
        }
      }
    }
    const update = () => {
      resize([innerWidth, innerHeight]);
      if (active) go("idle");
    };
    window.addEventListener("keydown", key);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", update);
    };
  });
  useEffect(
    () => () => {
      if (saved) URL.revokeObjectURL(saved);
    },
    [saved],
  );
  const [w, h] = size;
  const scale = Math.max(w / 1440, h / 900);
  const crop = {
    x: Math.max(12, w - Math.round(596 * scale)),
    y: Math.round(140 * scale),
    width: Math.min(w - 24, Math.round(578 * scale)),
    height: Math.max(
      40,
      Math.min(
        h - 80 - Math.round(140 * scale),
        Math.round((620 * scale + 80 < h ? 478 : 244) * scale),
      ),
    ),
  };
  const tray = (
    <button onClick={() => open(!menu)} aria-label="AgentHub 菜单">
      <img src={icon} />
      AgentHub
      <ChevronDown />
    </button>
  );
  const capture = (
    <button onClick={() => go("shot")}>
      <ScanLine />
      快速截图 <kbd>{shortcutLabel(prefs.capture, mac)}</kbd>
    </button>
  );
  if (active)
    return (
      <QuickShot
        host={service}
        frame={frame}
        copy={prefs.copy}
        initialSelection={page === "preview" ? crop : undefined}
      />
    );
  return (
    <div className="demo">
      <div ref={background} className="demo-bg" onClick={() => open(false)} />
      <header>
        <b>{device}</b> · {system}
        <span />
        {mac && ready && tray}
      </header>
      {page === "settings" && (
        <div className="demo-settings">
          <div className="demo-sidebar">
            <b>设置</b>
            {[
              "agents",
              "skills",
              "appearance",
              "shortcuts",
              "backup",
              "network",
              "hosts",
              "permissions",
              "about",
              "logs",
            ].map((tab) => (
              <div key={tab} aria-current={tab === "shortcuts"}>
                {zh.settings.tabs[tab]}
              </div>
            ))}
          </div>
          <div className="demo-main">
            <ShortcutSettings service={service} key={id} mac={mac} />
          </div>
        </div>
      )}
      {saved && page === "idle" && (
        <button className="demo-image" onClick={() => setSaved("")}>
          <img src={saved} />
          关闭预览
        </button>
      )}
      <nav>
        {ready && (
          <>
            {capture}
            <button onClick={() => open(!menu)}>
              <Command />
              命令面板
            </button>
            <button
              onClick={() => go(page === "settings" ? "idle" : "settings")}
            >
              <Settings2 />
              {page === "settings" ? "返回桌面" : "设置"}
            </button>
            <span />
            {!mac && tray}
          </>
        )}
      </nav>
      {menu && (
        <div className={"demo-menu " + (mac ? "above" : "below")}>
          <strong>{device}</strong>
          {capture}
          <button onClick={() => go("settings")}>
            <Keyboard />
            快捷指令设置
          </button>
        </div>
      )}
      <footer>
        原型演示
        <select
          aria-label="系统"
          value={system}
          onChange={(e) => {
            change(e.target.value);
            go("idle");
          }}
        >
          {["macOS", "Windows", "Linux"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        {[false, true].map((r) => (
          <button
            key={String(r)}
            aria-pressed={remote === r}
            onClick={() => {
              activate(r);
              go("idle");
              setSaved("");
            }}
          >
            {r ? "UU 远程" : "本机"}
          </button>
        ))}
        {remote && (
          <label>
            <input
              type="checkbox"
              checked={installed}
              onChange={(e) => {
                install(e.target.checked);
                go("idle");
                setSaved("");
              }}
            />{" "}
            远端已安装
          </label>
        )}
        <span />
        {ready
          ? remote
            ? "仅保留在 build-01（模拟）"
            : "截图保留在本机"
          : "远端未安装，截图不可用"}
      </footer>
    </div>
  );
}
createRoot(document.querySelector("#root")).render(
  <I18nextProvider i18n={i18n}>
    <Demo />
  </I18nextProvider>,
);
