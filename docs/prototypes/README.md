# 需求原型目录

首次使用时在项目根目录运行 `npm ci` 和 `./prototype.sh`，生成并打开本地 HTML 目录。

```sh
./prototype.sh                     # 生成全部原型并打开本地目录索引
./prototype.sh --list              # 列出原型
./prototype.sh preview --no-open   # 生成预览原型并显示文件地址
./prototype.sh toolbox             # 打开工具箱，体验共享清单和本机登录挂载
./prototype.sh quick-shot          # 打开快速截图交互原型
./prototype.sh agent-messages      # 打开 Agent 单入口与小队协作原型
./prototype.sh workflows           # 打开独立工作流编排原型
./prototype.sh subagents           # 生成并打开 Subagent 原型
```

原型文件默认输出到 `docs/prototypes/dist/`，可以用浏览器或 AgentHub 打开。修改源码后重新运行命令更新对应文件。

目录页由 `catalog.html`、样式和 [catalog.json](catalog.json) 生成。原型名称、实现状态、当前实现说明（`implementation`）、入口及旧网址集中维护在清单中，终端和目录页按清单顺序展示。修改清单后运行 `./prototype.sh --no-open` 更新目录页。开发时需要热更新可显式传入 `--port 4176`。

仍在清单中登记的旧网址由 Vite 开发服务跳转，并保留查询参数。

## 已退役的原型

旧演示的源码与界面保存在 [Git 历史](https://github.com/JTBlink/agent-hub/tree/2ec6f12f16a094a03447ddbfba862a688af5bee8/docs/prototypes)，之后退役的原型附各自的固定版本。核对当前行为时使用对应的正式说明与验收入口。

| 原型         | 当前行为与验收入口                                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI Native    | [退役前源码与验证记录](https://github.com/JTBlink/agent-hub/tree/fc5dd6409182ac113b8388666b7e0be9c1d354bb/docs/prototypes/ai-native)。独立工作流模块见[工作流编排](workflows/README.md)。 |
| 任务与终端   | [终端架构与基准](../architecture/terminal.md)、[任务面板验收](../../tests/browser/task-panel.mjs)                                                                                         |
| Herdr 侧栏   | [Herdr 架构](../architecture/herdr.md)、[侧栏验收](../../tests/browser/herdr-sidebar.mjs)                                                                                                 |
| 发现与安装   | [自动化包](../product/automation-packages.md)、[发现页布局验收](../../tests/browser/discovery-layout.mjs)                                                                                 |
| Hosts 方案   | [Hosts 验收](../../tests/browser/settings-hosts.mjs)、[交付记录](https://github.com/JTBlink/agent-hub/issues/271)                                                                         |
| Runner 管理  | [领域上下文](../../CONTEXT.md)、[任务面板 Runner 测试](../../src/components/tasks/TaskBrowser.test.tsx)                                                                                   |
| 终端首次打开 | [#238 不实施][issue-238]、[欢迎页测试][first-entry-test]、[原型固定版本][first-entry]                                                                                                     |

[issue-238]: https://github.com/JTBlink/agent-hub/issues/238
[first-entry-test]: ../../src/components/terminal/tests/TerminalWorkspace.test.tsx
[first-entry]: https://github.com/JTBlink/agent-hub/tree/4076027671f101a0d92e61766485c0476c4243b7/docs/prototypes/terminal-first-entry

## 维护规则

原型的登记、验收和清理见 [需求原型维护规则](../../.agents/rules/project/prototypes.md)。
