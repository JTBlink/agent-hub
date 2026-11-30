# AgentHub 接入 Herdr Core

参考 [官方 Herdr App](https://github.com/herdrdev/herdr-app/tree/4c14b47be28c917022991184ea4cfdb70646aaa7) 的 Core 协议和布局分工。源码在本机 `~/work/github/herdr-app`。本机协议实测版本为 `hc 0.1.22`，协议代数为 1。

## 接入边界

| 能力       | 官方 Herdr App                                                            | AgentHub                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 核心连接   | `hc connect` 上的分帧 JSON-RPC 和终端数据流                               | 复用一个分帧控制连接。终端视图通过 `hc attach` 挂接至现有 PTY 和 xterm。 [官方连接实现](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/src/hc.rs#L356-L448)                                                                                                                                                                                                                                  |
| 终端与布局 | Core 管进程，App 管空间、标签、分屏和焦点                                 | AgentHub 管项目、工作树、标签、分屏和放大状态。已安装 HC 时，普通 Shell 和 Agent 标签通过统一入口创建并拥有各自的 Core 终端。打开工作树时挂接共享标签，并跟随 Herdr App 中的标签新增与关闭。显式关闭共享标签或窗格会结束对应的 Core 终端，切换工作树或退出应用时仅断开查看器。未安装 HC 时使用内嵌 PTY。 [官方布局模型](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/src/model.rs#L11-L45) |
| 工作台状态 | 先接收带序号的快照，再消费事件。共享布局投影存在版本化 `herdr-app` 文档中 | 当前从控制连接读取终端快照和 Herdr App 的空间文档。侧栏的空间新建、重命名、排序和关闭通过版本校验更新共享文档。AgentHub 窗格的尺寸与焦点保存在本地。 [事件订阅](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/src/hc.rs#L513-L525) · [版本化文档](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/src/mirror_sync.rs#L75-L104)                          |
| Agent 启动 | 启动明确的程序及参数，Codex 使用 `--no-daemon`                            | 复用共享启动方案和原生首条提示词参数。新受管执行先保存任务令牌，再用令牌找回不确定的启动回执。旧 TUI 未决检查点仍绑定旧执行，等待原任务完成。 [官方默认启动配置](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/defaults/programs.json#L6)                                                                                                                                                   |

## 优化验证

本机使用同一批终端比较十次 `terminal.list` 查询。逐次启动 `hc ls --json` 的中位数约 6.2 毫秒，常驻分帧控制连接约 0.33 毫秒。记录只覆盖查询成本。独立测试终端验证了握手、事件订阅初始快照、终端字节往返和断开连接后进程仍运行。

若将字节流也迁入常驻连接，用 xterm 解析完成的 ACK 累加已消费字节并返还 `CREDIT`。接入前验证常用终端查询的自动回复不会被当作用户输入，核对重连后的历史回放、尺寸、焦点和背压。 [官方消费与流量额度](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/src/terminal.rs#L570-L605) · [官方重连恢复](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/src/window.rs#L911-L928)

## 安装与平台验证

侧栏的「安装 Herdr Core」根据官方清单选择系统和架构，校验 SHA-256 后解包，核对二进制版本，再发布 AgentHub 的安装记录。现有官方安装可直接使用。Windows 压缩包随附的 ConPTY 文件会一起保留。 [官方安装说明](https://github.com/herdrdev/herdr-core#install) · [官方版本清单](https://releases.herdr.dev/core/latest.json)

打开 Herdr 侧栏会查询 Core 状态。已安装但尚未运行时，官方状态命令可以启动守护进程。项目跟随开关控制是否自动打开当前项目的工作空间和终端。

macOS 已在隔离目录用官方包验证安装与校验失败回退，并在 AgentHub 开发版验证分屏与脱离。Linux ARM64 已在本机 Docker 验证真实 Core 协议。Windows 已核验发行包、ConPTY 文件和 CLI 版本，官方 Core 拒绝在已有桌面会话的提权 SSH 环境启动，终端需在 Windows 桌面验收。Personal 构建关闭 Herdr 功能，安装入口和 IPC 不参与该产品构建。

## 共用空间

普通终端和 Agent 在 HC 的 `herdr-app` 文档中登记为标签页，优先复用同一 checkout 的共享空间。两端通过 `doc.get` 和带版本校验的 `doc.set` 读取和更新同一份数据。HC 可以独立服务 AgentHub。首次启动 Herdr App 时，只要连接到对应的 HC，就能读取已保存的空间。

打开共享空间或其中的 Agent 时，AgentHub 按共享文档的标签 ID、顺序和分屏结构挂接当前工作树的活跃窗格。已有终端按会话和终端身份复用，窗格数量按实际挂接计算。启动时先尝试挂接入口工作树的现有 HC 标签，再恢复本地 Shell。共享标签显示显式名称或前台程序、Agent 的动态名称。新建、分屏和重命名通过 HC 更新共享文档。

侧栏按来源列出 HC 和旧版 TUI 的本机会话。每个 HC session 使用自己的文档和终端编号，TUI session 通过其独立适配器读取。切换视图时使用对应会话，不跨会话移动终端。TUI 模式每个会话只显示一个 `herdr-tui:<session>` 终端。在侧栏切换项目、工作树或 Agent 时，复用该终端并定位到原生 TUI 中对应的 Pane。普通终端继续使用默认 HC 会话。手动同步时，选中 HC session 作为导入目标；从 TUI 发起时导入默认 HC。

命名 HC session 的显示名由 AgentHub 保存，原连接标识继续用于挂接。删除时要求会话无运行中的终端，确认停止对应 HC 实例后，将其状态目录移入同级 `.archived` 目录。默认会话受保护。

## 同步旧版 Herdr TUI

Core 与旧 TUI 均已安装时，可从 Herdr 侧栏的「更多」菜单选择「同步 Herdr TUI 工作空间」。同步读取运行中的本机 TUI 布局和已停止会话的本地布局，按规范 checkout 路径复用 Space，保留 Tab、分屏和每个 Pane 的 Agent 会话 ID。相同 checkout 的独立 Core 终端归入共享 Space，旧导入记录可通过再次同步升级。

打开对应 Space 时，仍在 TUI 运行的 Agent 会直接定位到原窗格，可继续当前任务。原会话退出后，再次打开 Space 会在 Core 用 Agent 的原生恢复命令和精确会话 ID 继续对话。普通 Shell Pane 会在原目录打开新 Shell。同步成功后侧栏直接刷新。缺少会话 ID 或 Agent 未安装时，打开空间会显示错误。
