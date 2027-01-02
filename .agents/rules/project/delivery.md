# 测试、任务与交付规范

先读 [验证与交付证据通用规则](../verification.md)。
任务约定见 [Issue tracker](issue-tracker.md) 与 [分诊状态](triage-labels.md)，提交见 [提交规范](commit-conventions.md)。

## 验证选择

涉及共享设置或系统独占资源时，按[多产品共存](product-development.md#多产品共存)验收。

| 改动                      | 验证要求                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Skill 与文档              | frontmatter、文件引用、规则一致性、隐私、tracker 状态、对改动的 Markdown 运行 `npx prettier --check <路径>`、`git diff --check` |
| 前端逻辑与 UI             | `npm test`、`npm run lint`、`npm run build`；UI 另按 [UI 规范](ui-guidelines.md) 验收                                           |
| Rust、command 或 CLI      | 相关行为测试、Rust 格式、严格 Clippy；跨端变更同时检查前端                                                                      |
| migration、文件系统与恢复 | 覆盖升级、重复执行、路径边界、部分失败与恢复的集成测试                                                                          |
| 版本与发布                | 版本一致性与相关发布脚本检查；各平台原生验收不能由单平台结果替代                                                                |

标准命令从项目根目录执行：

```bash
npm test
npm run lint
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
git diff --check
```

- 根据影响选择检查；文档改动不必编译应用。仓库要求提交拉取请求前执行 Rust 全量测试、格式和 Clippy 检查。
- 同一检出内串行运行 `npm test`、`npm run build` 和其他会重建[帮助文档生成目录](help-maintenance.md#自动检查与生成物)的命令。开发服务器监听帮助正文和 `CHANGELOG.md`，改动触发的生成结束后再启动这些检查。
- 独立检出复用 Rust 构建缓存时，把 `CARGO_TARGET_DIR` 限定在 Cargo 命令和对应的[产物清理](development.md#构建产物保留规范)中。前端测试继承其他检出的缓存路径时，[CLI 构建测试](../../../scripts/app/run-rust-cli.test.mjs)可能将该路径与当前检出的默认目录比较。遇到此类路径断言失败，用 `env -u CARGO_TARGET_DIR npm test -- scripts/app/run-rust-cli.test.mjs` 复验，再在相同环境下运行完整前端测试。保留显式指定缓存路径的测试覆盖。
- 全量前端测试报帮助生成目录 `ENOTEMPTY` 或生成文件（如 `src/generated/help/catalog.ts`）`ENOENT` 时，先核对同一检出内的生成进程。等其他生成命令结束后，用 `npm test -- --no-file-parallelism` 复验完整测试集，记录原失败与复验结果。串行仍缺文件时检查生成步骤和引用路径。
- 每个缺陷修复添加能重现问题的回归测试。模块专用测试放在被测文件所在目录的 `tests/` 子目录，跨模块流程使用对应集成测试入口。目录、命名和清理要求见[测试与变更范围](coding-standards.md#测试与变更范围)。
- 测试描述行为，避免只匹配实现细节。确认通过后不无故重复同一检查。
- 按候选 SHA 记录实际命令和结果，区分本次失败、已有失败和未执行检查。接手 Rust 候选时，分别核对各产品的编译、严格 Clippy 和适用测试，推送前补跑缺少的门禁。
- 性能与复用设计按[审查与交付证据](coding-standards.md#审查与交付证据)和 [性能测量规则](../performance.md#测量与回归)提交分析与验证。纯文档改动验证规则与引用。

涉及 CLI、共享 core 或桌面进程的交付，按 [CLI 自动更新约定](development.md#cli-自动更新约定)核对发布与运行实例。

## 自动化测试分层

| 验证目标            | 首选方案                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| Rust 逻辑和公开接口 | 用 `cargo test` 执行模块、集成和文档测试。涉及 SQLite、文件系统或其他进程时，用临时数据验证真实边界。  |
| CLI 命令            | 用脚本或 `assert_cmd` 运行真实命令，断言退出码、输出和必要的副作用。                                   |
| 前端状态和交互      | 用 Vitest 验证筛选、加载、失败和重试。涉及布局、滚动或渲染时，复用现有的浏览器或 WebKit 测试脚本。     |
| 桌面端到端          | 优先复用已有的原生验收脚本。新增跨平台 Tauri 端到端用例时，首选 WebdriverIO 和 `@wdio/tauri-service`。 |

- 日常开发先运行受影响的测试，交付前按上文的验证要求执行检查。Rust 测试执行成为 CI 瓶颈时，可评估 `cargo-nextest`，并保留文档测试入口。
- WebdriverIO 沿用 Tauri 官方默认配置 `driverProvider: "embedded"`。在测试构建注册 `tauri-plugin-wdio-webdriver`，可在 macOS、Windows 和 Linux 上驱动应用内的 WebView。需要外部驱动时，Windows 和 Linux 可选用 `tauri-driver`。需要 `browser.tauri.execute()`、IPC mock 或应用日志收集时，再按需启用 `tauri-plugin-wdio`。这些测试插件只在测试构建中启用。见 [Tauri WebDriver 指南](https://v2.tauri.app/develop/tests/webdriver/)和 [WebdriverIO Tauri 配置](https://webdriver.io/docs/desktop-testing/tauri)。
- 端到端用例聚焦必须经过真实桌面环境的关键流程。引入 WebdriverIO 时先选一条流程试点，例如从点击「分享」到读回系统剪贴板。确认在本地和 CI 均可重复运行后，再按覆盖缺口扩大范围。
- 跨端回归使用固定样例和独立测试环境，保留能复现问题的最短用例。以截图分享为例，脚本分阶段记录页面快照、PNG 生成和系统剪贴板读回。验收应确认图片由本次操作写入，并核对长图包含首尾内容。
- 桌面验收默认使用脚本和可断言的接口。只有需要观察脚本无法验证的原生弹窗、窗口焦点或跨应用粘贴时，才考虑 `cua-driver` 等 GUI 工具，并在验收记录中写明理由。

Rust 工具参考见 [Cargo 测试](https://doc.rust-lang.org/cargo/commands/cargo-test.html)、[assert_cmd](https://docs.rs/assert_cmd/)和 [cargo-nextest](https://nexte.st/)。

涉及界面或功能变化，交付前核对[原型同步](prototypes.md#随正式实现同步)与[文档清理](domain.md#变更后的文档清理)是否完成。用当前版本验证相关入口，并区分真实执行和合成数据演练。

### 浏览器验收

- 页面和原型默认在无头浏览器中验证。同一轮复用实例，需隔离的场景使用独立上下文，结束后关闭本轮创建的资源。仅在用户明确要求打开预览时启动可见页面，复验时复用已有页面。
- 原型导出用 `./prototype.sh <名称> --no-open`，热更新追加 `--port <端口>`。直接使用返回的地址，不再调用系统打开命令。
- 验证文字放大时沿用[应用缩放入口](../../../src/lib/textScale.ts)。独立预览同步设置根元素的 `zoom` 和 `--app-scale`，不要用根字号代替。按[交互验收清单](ui-guidelines.md#交互验收清单)核对窄窗口和放大组合下的关键操作。

## 任务、提交与发布

- 按 [Issue tracker](issue-tracker.md) 更新规格、任务状态和依赖；完成时写入真实验证和重要文件链接，有索引时同步。
- 当前会话已授权提交时执行领取与交付提交，否则保留本地记录；不能因此停止已经授权的实现。
- Git 提交格式、正文、隐私与 Standards / Spec 两轴审查统一遵循 [提交规范](commit-conventions.md)，不重复维护另一份要求。
- 每次收尾检查用户可见行为、发布流程或兼容性变化，必要时更新 `CHANGELOG.md`。
- 本技能交付范围为开发、检查与已授权的提交；普通开发不自动触发 tag、Actions 或 Release。
