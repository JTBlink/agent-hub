# 多机器监控

多机器监控是独立的 `fleet-monitor` 产品特性，提供工作台路由 `/fleet-monitor`、机器侧栏、资源明细与未读提醒。标准版包含本机和已配对的 Herdr 机器，个人版可以只监控本机。未选用该特性的产品不注册监控路由、IPC 或后台调度。

## 机器与连接

- 本机标识为 `local`。远端机器以 Core 来源和远端机器 ID 定位，机器名称可变。
- 连接状态来自 Herdr，采样状态由监控服务维护。连接在线的机器可以暂时读不到指标，离线机器仍可保留上次有效读数。
- 侧栏复用机器列表和 Herdr 的底部切换菜单。添加、重命名、重连和移除由 Herdr 机器管理负责。与应用管理互跳时携带来源和机器键，应用批次继续使用提交时核验过的目标。
- 关闭 Herdr 功能时，仍可采样本机。监控独立维护快照、历史与提醒，不依赖应用清单和应用执行记录。

## 采样与提醒

[监控服务](../../src-tauri/src/core/fleet_monitor/mod.rs)管理采样节奏、远端并发、退避、内存中的滚动历史和告警恢复判断。[桌面命令](../../src-tauri/src/commands/fleet_monitor.rs)提供快照、按需进程读取、未读、已读和设置接口。远程读数通过已核验的 Herdr 连接执行固定的只读探针。

前台页面定时更新。后台采样和系统通知由监控设置控制。提醒使用机器键和类型去重，保存的告警和已读状态留在本机。详情按需读取进程名称、PID、CPU 和内存。已配对机器的 Herdr 进程记录提供 PID 和终端标识，当前接口缺少可用于核验前台进程的启动身份。监控详情因此只显示已采样的进程信息。

## 验证

常规回归使用监控 Rust 单测与前端页面测试。拥有授权的 Herdr 连接后，可以运行以下命令验证本机和默认 Core 内每台在线机器的 CPU、内存、磁盘和进程。

```sh
AGENT_HUB_FLEET_SMOKE=1 cargo test --manifest-path src-tauri/Cargo.toml --lib core::fleet_monitor::tests::live_fleet_smoke -- --ignored --nocapture
```

界面和交互的参考见[多机器监控原型](../prototypes/fleet-monitor/README.md)。
