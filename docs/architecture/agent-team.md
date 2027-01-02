# Bot 模块技术方案

[产品设计](../plans/agent-collaboration.md) · [前端入口](../../src/features/agent-team/routes.tsx) · [桌面命令](../../src-tauri/src/commands/agent_team.rs)

## 群聊与任务

[群聊操作](../../src/features/agent-team/GroupWorkPanel.tsx)按群、话题和最后一条讨论消息定位需求与任务。整理草稿只读取当前话题中的讨论和已获得的公开回复，排除终端启动记录；不调用模型，不发送提示词。新讨论可再次转换。需求卡保存在本机，创建需求不会执行任务。

确认派单后，[投递入口](../../src/features/agent-team/dispatch.ts)单独创建执行会话，在运行记录中保存来源群、话题、消息和可选需求 ID。卡片读取同一运行状态，解散群后仍可通过任务页查询执行记录。[存储校验](../../src-tauri/src/core/skill_store/agent_team/group_tasks.rs)在同一写事务中对照上次保存的群席位、人员、工具、机器和项目绑定，再由原执行入口检查实际设备。旧记录无需迁移。

## 模块边界

`agent-team` 独立控制前端路由、工作空间入口和 Rust 命令。标准版与 Agent Flow 开启，个人版关闭。[工作空间顶栏](../../src/features/herdr/components/HerdrSidebarHeader.tsx)提供工作空间、Agent 状态与任务三个入口。打开任务或 Bot 聊天时，保留当前会话选择和可用的 Herdr 操作。[Bot 目录](../../src/features/agent-team/MessageDirectory.tsx)与工作空间分区独立折叠，混排单聊和群聊。聊天（`/messages`）保留窗口内的会话草稿，任务（`/agents`）聚合跨群任务、自动化验收与旧小队记录。两条路由共用一份加密记录，执行会话由聊天目录过滤。

| Orca 源码参照                                                                                                                                  | AgentHub 实现                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [身份、职责和记忆](https://github.com/stablyai/orca/tree/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/soul-memory)                   | [成员档案](../../src/features/agent-team/Members.tsx)将职责、长期记忆和各项目笔记分开保存。由用户编辑，不自动将模型输出写入记忆                                         |
| [每轮上下文](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/turns/bot-turn-context.ts)           | [提示词编译](../../src/features/agent-team/model.ts)只读选定项目的绑定，可选择加入最近四条请求和已确认摘录。已有 CLI 会话仍保留其原生上下文，彻底切换上下文时应新建会话 |
| [群成员会话](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/groups/bot-group-member-sessions.ts) | [群成员与历史](../../src/features/agent-team/rooms.ts)按群、项目、话题、成员及本次入群身份隔离。首次唤起才分配终端，退出后再加入会取得新身份                            |
| [群聊收件人](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/shared/bots/groups/bot-group-mentions.ts)      | 点名优先，支持 `@everyone`、`@all` 和 `@所有人`。去重、跳过代码块和引用，开头写错名称会阻止发送。指定默认回复者离开后恢复仅点名                                         |
| [群聊恢复](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/groups/bot-group-recovery.ts)          | [投递记录](../../src/features/agent-team/dispatch.ts)先写本地意图，再逐人发起调用。失去回执或中断时显示待核验，不自动重放                                               |

## 存储与投递

[本地存储](../../src-tauri/src/core/skill_store/agent_team.rs)复用现有数据库与设备密钥，将版本、成员、小队、群聊、会话和任务作为一份加密记录保存。单份明文上限 8 MiB。数据库写事务校验版本，拒绝旧窗口覆盖。发生冲突时界面停止继续派发，重新读取后再操作。页面内删除记录不会关闭原终端。

[执行适配器](../../src/features/agent-team/runtime.ts)核对项目、机器身份、会话、目录、终端地址和实例身份。本机新终端可能先返回地址，再报告 Agent 身份。后续读取和发送仍需匹配实时身份。远端创建前核对启动预览中的目录，续聊前核对工作区、标签、终端身份及可接收状态。机器离线、目标变更、等待权限或回执不确定时不自动改投其他成员或机器。

[会话视图](../../src/features/agent-team/Conversation.tsx)参考 [Orca 当前窗格的模式切换](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/renderer/src/components/terminal-pane/chat/use-terminal-pane-chat-state.ts)，按会话和成员挂接原终端。首次本机普通聊天在数据库同级的 `agent-homes/<成员 ID>` 下工作。目录由后端推导，只允许已登记的本机成员，拒绝外部路径和符号链接。此工作目录不构成操作系统沙箱。

### 聊天图片

[聊天输入框](../../src/features/agent-team/ChatComposer.tsx)参考 [Orca 的图片草稿交互](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/native-chat.mdx)，与 Agent 侧栏共用[图片读取和去重](../../src/hooks/useDraftImages.ts)。一次最多 20 张，支持 PNG、JPEG 和 WebP。粘贴时只对同一次操作中的重复图片去重。未发送的图片留在当前窗口的会话草稿中。

[投递](../../src/features/agent-team/dispatch.ts)先检查实际收件人。未指定收件人或包含远程成员的群聊不发送图片或文字。远程 Codex 和 Claude 原生单聊先确认接收机器，探测执行端图片能力，再作为原生图片内容随本轮传递，编码后合计最多 2 MiB。旧版执行端不支持图片时保留草稿。本机确认发送后复用[本机临时文件](../../src-tauri/src/core/preview/packets.rs)，同一轮的本机收件人共用一份。提示词只授权读取列出的图片路径，并保留末尾的正文校验。消息记录保存图片数量，图片内容和临时路径不进入历史上下文。退出应用后临时文件会清理，后台任务需要在此之前读取。浏览器验收运行 `node tests/browser/agent-team-images.mjs`，剪贴板和 IPC 使用合成数据。

### 工作区窗格切换

[窗格标题栏](../../src/components/terminal/TerminalTabPanes.tsx)、[右侧栏的 Agent 标签页](../../src/components/AgentSidebarTerminal.tsx)与 Bot 聊天页共用[聊天与终端切换控件](../../src/components/ConversationModes.tsx)。本机 HC 中运行 Codex 或 Claude Code 的活动窗格可切换。终端模拟器持续挂载，聊天模式下隐藏终端并暂停其输入焦点和快捷工具。每个窗格独立记住视图，关闭后释放。

[工作区聊天](../../src/features/agent-team/WorkspaceChat.tsx)按项目、工作树、HC 会话、窗格、终端实例和工具核对已有的本机 Bot 单聊。匹配时复用原对话、草稿和续发逻辑。没有关联的终端复用公开消息读取器、时间线和输入控件。桌面端从当前窗口的终端客户端取得实际目录和前台进程，仅允许读取该进程的会话。发送前再核对会话 ID 和窗格身份，沿用 HC 的 `continue_prompt`。切换本身不会创建或恢复 Agent 进程。侧栏使用独立的 `hc:sidebar` 会话，切到「指令」再返回时保留聊天草稿。用 `node tests/browser/workspace-chat.mjs` 和 `node tests/browser/agent-sidebar-chat.mjs` 在合成工作区验收。

## 通用会话适配

桌面只管理页签、草稿、审批和阅读位置。工作空间和聊天复用 [标签栏](../../src/components/WorkspaceTabStrip.tsx)，分别管理选择、关闭和恢复。同一个 HC 终端切换视图时不会启动新进程。HC 在 `default` 托管交互终端，在 `agent-core` 用 `terminal.run` 和 `no_parent` 托管配套 CLI 的 [Session Worker](../../src-tauri/src/core/agent_session/socket.rs)。Worker 终端名由 `asw-` 和 24 位摘要组成。标签记录完整运行身份、服务和协议版本。Unix Socket 按用户、数据库路径和协议隔离，目录权限 0700，Socket 权限 0600。桌面退出只断开客户端。

[能力表](../../src/lib/agentProviders.json)由前端和 Rust 共用。程序的可启动性、可解析的历史、原生协议及后台恢复能力分别判断。以用户在成员设置中选择的工具、执行机、项目、可执行程序和当前配置为准。支持原生会话的本机和远程 Bot 新单聊、全员支持原生会话的新群默认使用原生聊天，首次发送前可改为终端托管。其他群和任务默认保留 HC 入口，新建时可按需选择原生会话。Windows 仍沿用终端路径。

原生图片和上下文用量使用 v7 会话服务。由旧版升级前，先在旧版处理待审批请求，等待执行中的轮次结束或确认停止，再切换配套桌面端和 CLI。新版可读取已完成的回执。旧进程仍在执行时，须回到旧版处理审批或停止，避免重复发送。

### 回复操作与上下文

聊天顶部展示历史、详情和设置。单聊的「从本轮创建新会话」把当前可见问答引用到新草稿，保留原聊天，不复制终端、审批或附件。已有新会话草稿时不覆盖。上下文只显示当前会话执行工具报告的用量和上限。Codex 使用最近一次请求的用量，Claude 使用最后一条主会话消息用量和对应模型窗口，ACP 使用 UsageUpdate。缺少有效数值时显示暂无报告。

本机 Codex 同时打开多份会话记录时，按首行元数据排除子任务，只接续唯一可确认的主会话。原终端断开后可以把草稿转到新会话，由用户确认后发送。

### 远程终端回复

已存在的终端会话保留原通道。Codex 和 Claude Code 的新投递携带轮次标记。桌面端根据已保存的投递记录定位机器和终端，通过配套 CLI 的 `agent-session-request` 只读请求查询该轮公开回复。读取前后核对工作区、终端身份与执行工具，执行机校验前台进程与目录。没有标记的旧记录按 Bot 名称和请求摘要匹配，重复或无法确认时不展示猜测结果。终端已结束时，只读核对原地址、实例、启动标签、目录和生命周期。远端 Python 3 在 Codex 本机历史中按启动时间、目录和本轮标识或请求摘要匹配，只返回唯一完成的公开答复和用量，无法确认则不猜测。不能向已结束的终端发送，可将草稿转到新会话。重开会话时仅对进入可见区域的历史消息串行补读，当前窗口最多缓存 64 条已匹配的公开答复。读取失败时停止自动查询并提示检查连接和版本。未匹配时可手动查看终端画面，不把屏幕内容作为回复或后续上下文。

### 交接和路由

- 本机 Codex 和 Claude 单聊在一轮完成或确认中断后可交给终端。Worker 校验最近一轮的投递、目录、程序及会话 ID，先释放空闲连接，再持久化交接意图，使用原 ID 启动 HC 终端。重复请求返回已记录的目标。启动结果不明时禁止再次启动。此后 Chat 和 TUI 共用该终端，Chat 从交接时间开始补读，之前的答复仍用原生回执。
- 远程模式通过已配对的 HC 连接核对机器 ID 与会话，使用 machine.exec 通过标准输入将单个收件人的请求发送给执行机配套 CLI。目标机器通过自己的 Unix Socket 启动或连接 Worker。正文快照、事件序号、审批和取消沿同一路径返回。账号、凭据和其他群成员的会话留在各自机器。两端需安装支持 agent-session-request 的同产品版本。
- 新群按选择顺序取第一位成员作为默认回复者。普通聊天无法投递给远程成员，混合群优先选第一位本机成员。已有群保留回复设置。群聊只向实际收件人投递，未点名时遵循群的回复设置。按成员和入群席位查找上一轮，重新加入后不复用旧上下文。任务执行人和审核人分别持有自己的会话、审批和结果。

| 工具                                       | 原生聊天                                                                                                                           | HC 终端                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Codex                                      | App Server stdio 通过 initialize、thread/start 或 thread/resume、turn/start 通信。只接受当前线程与轮次的事件                       | 支持按会话 ID 补读与 Chat / TUI 切换                                   |
| Claude Code                                | Worker 启动 Node.js 和随 CLI 编译的 Claude Agent SDK。query 输入流、canUseTool、interrupt 和 resume 分别处理输入、审批、停止与恢复 | 支持按会话 ID 补读与 Chat / TUI 切换                                   |
| OpenCode、Hermes、Gemini CLI、Cursor Agent | 共用 ACP v1，程序和参数分别注册。Hermes 支持指定 profile                                                                           | 使用 CLI 自己的交互界面。Hermes 用 chat -q 保持会话，自动化任务仍用 -z |
| Claude Agent Teams                         | 沿用 Claude 的团队模式                                                                                                             | 使用原终端                                                             |
| 自定义 ACP                                 | 执行机配置文件明确注册的独立程序                                                                                                   | 没有注册交互启动方式时只开放原生会话                                   |

本机 Codex 和 Claude Code 原生单聊按需读取可用模型。打开模型菜单或刷新时，Worker 在临时目录调用 Codex 的 `model/list` 或 Claude SDK 的 `supportedModels()`，不会发送聊天正文。菜单按工具返回的能力提供推理强度和 Codex Fast。选择随本窗口的草稿保留，发送后写入该轮投递，续聊读取最近一次选择。未选择时沿用工具配置。切换 Claude 模型或强度时以原会话 ID 恢复。成员搜索打开对应的独立会话，群聊、任务、远程和终端投递不使用单聊选择。

### 官方 Rust ACP SDK

Unix 配套 CLI 使用 [官方 Rust SDK](https://github.com/agentclientprotocol/rust-sdk) 的 `agent-client-protocol` 5.10.0，编译需 Rust 1.88 或更高版本。依赖随 `companion-cli` 启用。运行时只在 HC 托管的 Session Worker 内创建 ACP Client。Worker 将子进程的标准输入输出交给 SDK 的 ByteStreams，初始化、会话创建和加载、提示、取消、通知及权限响应都直接使用 SDK 类型。探测只发起初始化。Codex App Server 和 Claude SDK 单独处理各自的协议。

聊天端接收同一套公开事件和回执。新一轮只接收绑定会话的通知，加载过程的历史和私有推理不再追加。权限只匹配唯一的一次性选项，重复或长期授权选项不会被当作一次性授权。没有 ACP 支持的交互式程序继续通过 HC 的 PTY 使用。

### 接入一个新工具

1. 先确认目标机器上的交互启动参数。只有支持该程序的 HC 启动器才可注册终端入口。普通终端只开放挂接与手动操作。不能根据提示符或屏幕内容推断任务完成。
2. 如工具提供稳定公开日志，增加 [历史读取器](../../src-tauri/src/core/terminal/handoff/session.rs)，在能力表声明 history。核对前台进程、实例、目录及会话 ID。按消息标记合并聊天发送和 TUI 手动输入。快照最多读取末尾 4 MiB 和 80 轮。离线记录仅供阅读，群聊和远端不使用本机快照。
3. 如工具支持 [ACP v1](https://agentclientprotocol.com/protocol/v1/initialization)，声明 native 为 acp 和专用 acpArgs，复用 [Worker 的 ACP 接入](../../src-tauri/src/core/agent_session/native/acp.rs)。自定义程序可在标准版当前用户的 `~/.agent-hub/acp-agent.json` 登记，例如 `{"program":"/absolute/path/to/my-agent","args":["acp"]}`。文件最多 8 KiB，当前用户所有，禁止组及其他用户写入，不允许符号链接。仅用独立 argv 执行，不能覆盖内置条目。不要在参数中写入密钥。
4. 在成员设置点「检测接入能力」。新建原生聊天发送前也会检查。探测在独立目录进行，限时 10 秒。ACP 只发送 initialize，检查版本和能力，握手成功不等于模型账户可用。缺少程序、依赖、登录或超时分别提示。仅在协议允许时使用 [session/load](https://agentclientprotocol.com/protocol/v1/session-setup)，加载期历史不追加到新答复。工具不能恢复且原进程已退出时，需要新建会话。
5. 原生工具输出统一的公开文本、活动、审批和终态。ACP 默认不授予客户端文件系统与终端执行能力，只允许本次授权或拒绝。停止时取消待决审批并发送 [session/cancel](https://agentclientprotocol.com/protocol/v1/prompt-turn)，收到终态后再标记中断。新增专用协议只需在 Worker 中增加适配、校验、探测和测试，聊天视图无需按厂商分支。

### 断线和恢复

- 发送前检查可用性。失败时保留草稿，可手动选择已经支持的终端方式。投递开始后绑定 delivery，不自动切换路径，不重放。原生会话没有可挂接的 PTY。终端的启动参数不会直接传给原生适配器。
- Worker 最多同时运行 8 轮。Claude 和 ACP 最多保留 4 条空闲连接各 60 秒。续聊先核对上一轮、程序、目录、参数和会话身份，连接仍可用时复用。需要重建时使用原 ID。Codex 每轮按线程恢复。Worker 不存储私有推理。
- 每轮按 seq 更新，读取携带 after 时最长等待 5 秒。正文为最新快照，上限 256 KiB，另保留最近 64 条非正文事件。活动详情最多截取 2048 字符。中间检查点排除待审批输入与工具输出，最终回执按 delivery 加密保存。删除会话时清理对应回执。
- [超时策略](../../src-tauri/src/core/agent_session/native/deadline.rs)按状态计时。启动或恢复限时 90 秒。执行中按连续 60 分钟无进展计时，ACP 收到绑定会话的更新即可续期，长任务没有一小时总时限。仍受消息大小和连接读取上限约束。
- 审批最多等待 15 分钟，桌面离线也计时。等待期间的通知不延长审批期限。超时结束本轮并释放子进程，不授权。手动取消最多等 10 秒确认，超时记为错误。迟到的授权和对已结束投递的控制均拒绝。
- 进程退出或协议失联时保留已接收的公开内容，作废待审批请求。恢复历史失败时不另开进程重投，用户可核实结果后新建会话。桌面读取失败时仅重试读取，读到有效状态后恢复操作。
- 关闭桌面后 Worker 可继续执行，等待权限时由用户重新连接处理。Worker、HC 或机器停止后不保证仍在执行。已完成任务读取回执，未确认任务只展示检查点及待核验状态。待核验时不要通过其他入口重发。

### 后台会话回归验收

在隔离的数据目录和 HC 会话中运行配套 CLI 与桌面实例，给 Codex App Server、Claude Agent SDK、OpenCode ACP 配置本机延迟响应端点。该验证覆盖真实进程和协议，云端鉴权、计费及服务可用性需另行验证。

1. 通过桌面 WebView 的 `agent_team_native` 分别提交三条独立投递。在端点收到请求后、发回正文前退出桌面。重开时只按原投递编号读取，核对执行中状态或离线生成的最终正文。再次提交相同编号应返回相同会话、序号和答复，端点不应收到新的任务。
2. 用测试端连续产生超过 64 条事件，断线后用旧序号读取。核对完整正文、事件窗口和重复读取时的空增量。审批时分别验证一次性授权、拒绝、错误请求编号和取消。重启 Worker 后再按原编号查回执。
3. 在审批期间分别结束测试进程和单独关闭其标准输出。核对待审批入口失效、部分答复保留、迟到授权被拒绝。强制历史加载失败，确认旧答复仍可读、回放未混入新轮次、没有发出新提示。

## 自动化接口与验证

使用共享 Agent 入口的任务可在执行设置勾选原生会话，配置对应 `execution.backend = "native"`。保持默认启动方案且不传额外参数。默认仍走 HC 终端。执行前保存投递编号，运行中用 after 补读，最终正文进入原有任务日志。等待超时或需要审批时保留检查点，禁止自动批准或改走另一条路径。下一次核验按同一编号读取。明确续作或在复用期限内运行时，核对执行目录、工具和原回执后恢复。

[小队](../../src/features/agent-team/Tasks.tsx)读取本机任务和现有分组。手动运行前复核修订号、状态、权限和设备分配。由用户在[结果页](../../src/features/agent-team/RunPage.tsx)核对时间与日志，按任务 ID 和运行 ID 关联一次。失败、未知和未关联的运行支持记录异常，归档不会修改调度器。

[单元测试](../../src/features/agent-team/tests)覆盖成员边界、群内点名、上下文选择、退回修正、持久化顺序和未知回执。[桌面存储测试](../../src-tauri/src/core/skill_store/agent_team/tests.rs)使用临时数据库。浏览器验收使用 Vite、可解析的 playwright-core 和 Chromium，运行 `node tests/browser/agent-team.mjs`，可通过 `AGENT_HUB_BROWSER_TEST_ORIGIN` 和 `CHROME` 指定地址和可执行文件。浏览器只模拟 IPC。Herdr Core 另用本机两套隔离实例验证远端访问，通过测试终端验证慢启动与续发，不调用付费模型。
