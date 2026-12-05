import { useState } from "react";
import { Cloud, History, RefreshCw, ShieldCheck } from "lucide-react";
import { AppDialog } from "../../../src/components/AppDialog";
import { ToggleSwitch } from "../../../src/components/ToggleSwitch";

/** Demo of the existing shared backup settings, without remote side effects. */
export function ToolbarBackupPreview() {
  const [open, setOpen] = useState(false);
  const [automatic, setAutomatic] = useState(true);
  const [connected, setConnected] = useState(true);
  const [status, setStatus] = useState<"synced" | "pending" | "failed">(
    "synced",
  );
  const label = !connected
    ? "仅保存在本机"
    : status === "synced"
      ? "已同步"
      : status === "failed"
        ? "同步失败，修改已保存在本机"
        : "等待同步";
  return (
    <>
      <div className="toolbar-backup-notice">
        <Cloud size={15} aria-hidden="true" />
        <div>
          <p>工具栏设置随应用自动备份与云同步</p>
          <span>保存后跟随全局备份设置，其他设备恢复同一组快捷入口。</span>
        </div>
        <button type="button" onClick={() => setOpen(true)}>
          同步与备份
        </button>
      </div>
      {open && (
        <AppDialog title="同步与备份 · 交互预览" onClose={() => setOpen(false)}>
          <p className="editor-subtitle">
            此处演示应用统一备份设置，不连接真实远端。
          </p>
          <div className="backup-demo-row">
            <div>
              <h3>自动备份</h3>
              <p>工具栏保存后加入现有自动备份队列。</p>
            </div>
            <ToggleSwitch
              checked={automatic}
              title="全局自动备份预览"
              onChange={() => setAutomatic(!automatic)}
            />
          </div>
          <div className="backup-demo-row">
            <div>
              <h3>云同步</h3>
              <p>
                {connected
                  ? "已配置应用的统一备份远端"
                  : "未配置远端，工具栏仍可在本机使用"}
              </p>
            </div>
            <button
              type="button"
              className="app-button-secondary"
              onClick={() => {
                setConnected(!connected);
                setStatus("pending");
              }}
            >
              {connected ? "预览未连接" : "预览已连接"}
            </button>
          </div>
          <div className="backup-demo-status" role="status">
            <ShieldCheck size={16} />
            <span>{label}</span>
            <button
              type="button"
              className="app-button-secondary"
              disabled={!connected}
              onClick={() => setStatus("synced")}
            >
              <RefreshCw size={13} />
              立即同步预览
            </button>
          </div>
          <section className="backup-demo-scope">
            <h3>包含的工具栏设置</h3>
            <p>
              独立入口 ID、顺序、显隐、名称、图标、名称显示偏好、Agent
              与启动方案引用、启动位置。
            </p>
            <h3>保留在本机</h3>
            <p>
              项目绝对路径、安装检测、凭据、活跃终端、进程与启动回执。草稿和运行状态不备份。
            </p>
            <h3>
              <History size={14} />
              从历史备份恢复
            </h3>
            <p>
              使用应用统一历史版本与恢复入口。还原配置不重启会话；另一设备缺失的
              Agent 或方案需重新关联，不静默换方案。
            </p>
          </section>
          <div className="backup-demo-row">
            <button
              type="button"
              className="app-button-ghost"
              disabled={!connected}
              onClick={() => setStatus("failed")}
            >
              预览同步失败
            </button>
            <button
              type="button"
              className="app-button-primary"
              onClick={() => setOpen(false)}
            >
              返回工具栏配置
            </button>
          </div>
        </AppDialog>
      )}
    </>
  );
}
