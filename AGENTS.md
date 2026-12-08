# Repository Guidelines

本指南（仓库贡献指南）适用于 AgentHub 的开发、文档和发布工作。

开发、UI、测试与提交规则统一从[开发规范目录](docs/standards/README.md)查阅。

## 项目结构与模块组织

本仓库是 AgentHub（AI Agent 工作空间管理器）的 Tauri 2 + React 工程。`src/` 存放 React/TypeScript 前端，`src-tauri/` 存放 Rust 桌面端和 Tauri 配置，`docs/` 存放产品与架构文档，GitHub Issues 是规格、任务、依赖、讨论和状态的唯一来源；GitHub 同时承载 Actions、安装包与 Release。

完整的代码目录树与每个文件的职责说明见 [目录结构](docs/architecture/directory-structure.md)。以下是顶层模块概览：

- `src/views/`、`src/components/`：页面与共享 UI。
- `src/lib/`、`src/hooks/`、`src/context/`：共享逻辑、Tauri bindings 与状态。
- `src/features/herdr/`：Herdr 专属 UI、hooks、bindings 与终端适配；后端对应 `core/herdr/` 与 `commands/herdr/`，边界见 `docs/architecture/herdr.md`。
- `src/i18n/`：国际化资源（中/英/繁体）。
- `src-tauri/src/commands/`：Tauri IPC 命令层。
- `src-tauri/src/core/`：核心业务（技能库、同步引擎、Git 备份、合并引擎、扫描器）。
- `src-tauri/src/cli/`：agent-hub-cli 入口。
- `scripts/`：Node.js 构建、发布与版本管理脚本。
- [agent-hub-skills](https://github.com/JTBlink/agent-hub-skills) 维护公开 Skills 和自动化任务。应用内置内容以 `products/default-content.json` 固定版本。
- `docs/standards/`：开发、UI、测试与提交规范。
- `.agents/skills/`：随仓库共享的项目开发和版本发布 Skills。
- `docs/release/`：本项目的 GitHub Actions、桌面版本发布与验收规范。
- `docs/`：产品、架构与 ADR；后续规划统一放在 `docs/plans/agent-hub.md`。
- `docs/agents/`：工程技能的 Issue tracker、分诊标签和领域文档入口；任务按版本关联 GitHub Milestones。
- `.github/workflows/`：CI、跨平台安装包构建和主页部署。

新增代码遵循 [ADR-0006：文件体量、模块拆分与代码复用规范](docs/adr/0006-file-size-and-reuse-conventions.md)：页面文件超过 600 行、Rust 模块超过 800 行必须拆分；优先复用领域类型、路径解析、扫描器、bindings 和展示纯函数，禁止复制 Agent 路径、安全校验或诊断文案。

具体的 SOLID 落地、模块边界、状态迁移、错误处理与验证要求见[开发规范](docs/standards/coding-standards.md)。GitHub 与 GitLab 按[独立集成边界](docs/standards/coding-standards.md#github--gitlab-独立集成)分别实现和验证。

## 需求原型

原型属于需求资料，所有需求、UI 和交互原型统一放在 `docs/prototypes/<名称>/`。原型组件、样式、演示数据、页面入口及其专用检查文件集中在对应目录，不放在仓库根目录 `prototypes/`、正式源码 `src/` 或浏览器验收目录 `tests/browser/`。

原型可复用正式组件与主题，正式代码不得反向依赖原型。通用启动工具留在 `scripts/prototype/`；新增或迁移原型时同步更新 `docs/prototypes/catalog.json`、启动入口、文档链接和资源引用。真实功能的浏览器验收驱动及 fixture 仍按测试规范放在 `tests/browser/`。

## 构建、测试与开发命令

- `npm run tauri dev`：启动桌面应用开发环境。
- `npm run build`：执行 TypeScript 检查并构建前端。
- `npm run test`：运行前端测试。
- `npm run lint`：执行 ESLint。
- `cargo test --manifest-path src-tauri/Cargo.toml`：运行 Rust 测试。
- `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`：检查 Rust 格式。
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`：执行严格的 Rust 静态检查。

每次编译后、提交前和发布验收后都要清理过时的本地产物。每个目标最多保留一份最新可用产物，发布附件以 GitHub Release 为准，本地不另做备份。使用项目清理入口 `npm run app:prune`，详见[构建产物保留规范](docs/standards/development.md#构建产物保留规范)。

## 版本管理

版本号的唯一来源是根目录 `VERSION` 文件。以下命令会将版本同步到 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 和 `src-tauri/Cargo.lock`：

- `npm run version:set -- <version>`：设置并同步所有文件到指定版本。
- `npm run version:sync`：从 `VERSION` 文件读取版本号并同步到所有配置文件。

版本变更需在 `CHANGELOG.md` 的 `Unreleased` 章节记录对应的用户可见变更。

## 编码风格与命名约定

见[代码规范](docs/standards/coding-standards.md#编码风格与命名约定)。

## 隐私与示例数据

组织或个人专用的代码托管工作流、全局 Skill 路由及自动化业务实现不得放入本仓库，也不得成为对外 Skill 的依赖；这些内容留在其独立全局 Skill、目标项目或本地任务中。产品仅维护通用能力与公开扩展边界。

本项目对外发布。代码、内置任务、工程规范、文档与测试不得包含组织专属平台、内网域名、内部工具路由或公司账户信息；平台操作沿用目标项目声明的通用工具和流程，不绑定某个组织的基础设施。

禁止在代码、测试、文档、截图、fixture、日志或提交说明中写入可识别个人身份的信息，包括真实姓名、本机用户名、个人邮箱、电话号码、访问令牌以及包含用户名的绝对路径。任何真实姓名或账户名都禁止出现。用户主目录路径统一写成 `~/...`（例如 `~/projects/demo`），不得使用任何带账户名的绝对路径；其他示例使用 `<workspace>` 等不可关联个人的占位内容，邮箱只使用 `user@example.invalid` 等保留域名。提交前应搜索并清理个人姓名、用户名、邮箱和本机绝对路径。

## 测试规范

测试采用“单元测试就近、跨模块流程集中”的规则：前端 `*.test.ts(x)` 与源码同目录，Rust 模块测试放相邻独立测试文件，Rust 公共接口与 CLI 集成测试放 `src-tauri/tests/`，浏览器验收放 `tests/browser/`，构建脚本测试与脚本同目录。详细的命名、辅助代码、fixture 与清理规则统一见[开发规范：测试与变更范围](docs/standards/coding-standards.md#测试与变更范围)。

测试代码保持精简，覆盖可观察行为和关键边界；清理失效或无额外覆盖价值的测试脚本，保留缺陷回归与独有覆盖。测试名称应描述具体行为，例如 `creates_workspace_with_default_settings`。每次修复缺陷都应添加回归测试。提交拉取请求前，请运行 `cargo test`、格式检查和 Clippy 检查。

## 提交与变更审查规范

完整的 Git 提交标题、正文、提交前检查和双轴审查要求见 [Git 提交规范](docs/standards/commit-conventions.md)。需求状态、验证结果和版本里程碑必须及时回写对应 GitHub Issue。

收尾 worktree、合入本地主线或清理来源分支时，按[主线提交与分支收尾](docs/standards/commit-conventions.md#主线提交与分支收尾)执行。

每次提交前都必须检查本次变更是否影响用户可见行为、发布流程或兼容性；如有影响，及时在根目录 `CHANGELOG.md` 的 `Unreleased` 或对应版本章节中补充记录。

## 定时任务记录规范

维护 AgentHub 的任务存储、运行器或模板时，开发者必须遵循[定时任务本地记录规范](docs/architecture/automation-records.md)。该文档不是已安装任务的运行时业务协议，任务不应依赖本仓库文档作出停办、接管或恢复决策。记录要求：按任务包归集 `.local/runs/` 执行记录，业务信息保存在 `.local/state/task-state.json` 的命名扩展中，复用通用存储与回调约定。执行记录及业务状态仅保存在本机，不进入定义、导出、备份或同步；累计次数和人工接管状态不得随重跑清零。旧任务沿显式迁移流程兼容，不复制第二份权威记录。

## Agent skills

### Project development

<!-- agent-hub-task-workflow: github=ask-matt -->

本仓库的 GitHub 研发任务默认由 `ask-matt` 选择适用的需求、排障、实现和评审技能。Issue 操作遵循下方 Issue tracker 约定，具体实现与验证遵循本仓库开发规范。

在本仓库开发、调整 UI 或审查时，使用 [agent-hub-dev](.agents/skills/agent-hub-dev/SKILL.md)。工程技能共享的任务、标签与领域文档规则见 `docs/agents/`。领域上下文、架构文档和有效 ADR 保留原位。

每次修改 `agent-hub-cli` 的命令、参数、输出或行为，都要在同一次交付中同步更新 `agent-hub-skills` 的 `agent-hub-cli` Skill 和相关参考，提高 Skill 版本，并用实际 CLI 核对示例。交付时自动更新已安装的全局 `agent-hub-cli` Skill，并读回实际部署的版本。通过 `git config --local --get agenthub.skillsPath` 定位 Skill 仓库，修改前核实其 `origin` 为 `JTBlink/agent-hub-skills`。本机检出路径只保存在本地 Git 配置。

### Version release

准备、发布或续发桌面版和 SDK 时，使用 [agent-hub-release](.agents/skills/agent-hub-release/SKILL.md)。单独维护 GitHub Actions 时，使用全局 `github-cli` Skill，并读取 [CI/CD 配置](docs/release/ci-cd.md)。

### Issue tracker

Issues and specs live in GitHub Issues (uses `gh` CLI), grouped by release milestones. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the default five canonical triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout; read `CONTEXT.md`, `GLOSSARY.md` (if present), and relevant ADRs before working. See `docs/agents/domain.md`.

## 自动化与 Agent 启动

自动化任务的 Agent 能力可选，普通任务直接执行命令。需要 Agent 时，复用通用启动模块并优先使用 Herdr Core（`hc`）。后端选择、失败处理和入口契约见[开发规范：Agent 启动](docs/standards/coding-standards.md#agent-启动)。终端、任务面板与定时任务的模块边界见 [Agent 启动架构](docs/architecture/agent-launch.md)和[自动化编写规范](docs/product/automation-authoring.md)。

### Agent 启动职责与复用

- 所有需要 Agent 的入口（终端、项目任务、自动化模板、已安装任务适配器）复用共享启动配置与执行模块，禁止复制另一套 Agent 启动器、模型切换器、回执或状态存储。
- `core/agent_launch_config` 负责默认 Agent、可执行文件与参数解析；默认不固定模型，任务仅按用户明确选择追加参数。任务不得通过写全局配置或发送模型命令改变默认值。
- `core/agent_launcher` 与 `core/herdr/agents` 负责后端选择、空闲面板核验、启动和身份确认；已受理或结果不明时不切换后端重跑。
- `core/agent_execution` 与 Herdr 执行适配负责运行锁、检查点、提示词送达、去重、结果收回及关闭后恢复。只读 reconcile 不创建 Agent；continue 仅续作原 Agent；显式 recover 在确认旧 Agent/面板已关闭且送达无未决后重建，不因手动关闭 Tab 将业务判为完成或取消。
- 自动化任务只负责业务对象、授权、提示词、调度、租约、进展判断、额度和验收门禁；恢复前提供准确对象/版本、原批次与未决事项，恢复后读回实际身份及回执。控制器退出成功不代表业务完成，只有业务终态及安全收尾得到验证才结束跟进。
- 已安装任务采用薄适配器调用公开 CLI。新增共享恢复能力后，显式升级指定任务并保留 ID、日程、累计次数、租约、人工状态及历史；不得将公共生命周期实现复制进每个任务。
