# Agent 模块技术方案

[产品设计](../plans/agent-collaboration.md) · [前端入口](../../src/features/agent-team/routes.tsx) · [桌面命令](../../src-tauri/src/commands/agent_team.rs)

## 模块边界

`agent-team` 独立控制前端路由、活动栏和 Rust 命令。标准版与 Agent Flow 开启，个人版关闭。[工作台](../../src/features/agent-team/AgentTeam.tsx)在同一个活动栏入口下切换聊天与小队目录。聊天路由显示成员、群聊和最近会话，小队路由显示成员、待验收记录及自动化入口。草稿在当前窗口内按成员或群及会话隔离。两条路由共享一份加密记录，任务对话不出现在消息列表。身份与会话由此模块管理。终端通过 Herdr 适配器启动或续用，调度、运行历史和日志仍由现有自动化接口提供。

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

本机消息使用唯一轮次标识。仅在实时进程、终端实例与目录匹配时，尝试从 Codex 或 Claude 当前会话日志末尾 2 MiB 读取该轮公开答复。工具结果和思考块不进入答复。远端和无法确认结构化回复的场景回退到标明来源的终端画面。最新投递使用有次数上限的轮询，允许手动刷新和打开原终端。屏幕内容可能包含提示词和工具输出，不等同于模型的最终答复。原始画面不会自动写入本模块的历史，只有用户保存的摘录会持久化。核验者的只读要求通过提示词传达，执行权限由原工具及环境控制。成员之间的接力需要用户选择目标并确认。

## 自动化接口与验证

[小队](../../src/features/agent-team/Tasks.tsx)读取本机任务和现有分组。手动运行前复核修订号、状态、权限和设备分配。由用户在[结果页](../../src/features/agent-team/RunPage.tsx)核对时间与日志，按任务 ID 和运行 ID 关联一次。失败、未知和未关联的运行支持记录异常，归档不会修改调度器。

[单元测试](../../src/features/agent-team/tests)覆盖成员边界、群内点名、上下文选择、退回修正、持久化顺序和未知回执。[桌面存储测试](../../src-tauri/src/core/skill_store/agent_team/tests.rs)使用临时数据库。浏览器验收使用 Vite、可解析的 playwright-core 和 Chromium，运行 `node tests/browser/agent-team.mjs`，可通过 `AGENT_HUB_BROWSER_TEST_ORIGIN` 和 `CHROME` 指定地址和可执行文件。浏览器只模拟 IPC。Herdr Core 另用本机两套隔离实例验证远端访问，通过测试终端验证慢启动与续发，不调用付费模型。
