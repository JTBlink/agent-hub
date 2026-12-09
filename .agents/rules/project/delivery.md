# 测试、任务与交付规范

先读 [验证与交付证据通用规则](../verification.md)。
任务约定见 [Issue tracker](issue-tracker.md) 与 [分诊状态](triage-labels.md)，提交见 [提交规范](commit-conventions.md)。

## 验证选择

| 改动                      | 验证要求                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------- |
| Skill 与文档              | frontmatter、文件引用、规则一致性、隐私、tracker 状态、`git diff --check`             |
| 前端逻辑与 UI             | `npm test`、`npm run lint`、`npm run build`；UI 另按 [UI 规范](ui-guidelines.md) 验收 |
| Rust、command 或 CLI      | 相关行为测试、Rust 格式、严格 Clippy；跨端变更同时检查前端                            |
| migration、文件系统与恢复 | 覆盖升级、重复执行、路径边界、部分失败与恢复的集成测试                                |
| 版本与发布                | 版本一致性与相关发布脚本检查；各平台原生验收不能由单平台结果替代                      |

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
- 每个缺陷修复添加能重现问题的回归测试。测试目录、命名、辅助代码及精简清理规则统一见[开发规范：测试与变更范围](coding-standards.md#测试与变更范围)。单元测试就近放置，跨模块公开流程集中验证；删除测试前确认独有覆盖与引用，清理后运行受影响的验证。
- 测试描述行为，避免只匹配实现细节。确认通过后不无故重复同一检查。
- 记录真实执行结果，区分本次失败、已有失败和未执行检查；未运行或未完成的验收不能写成通过。
- 性能与复用设计按[审查与交付证据](coding-standards.md#审查与交付证据)和 [性能测量规则](../performance.md#测量与回归)提交分析与验证。纯文档改动验证规则与引用。

涉及 CLI／共享 core 的交付还应遵循[CLI 自动更新约定](development.md#cli-自动更新约定)：检查实际入口的新命令与代表性读取；涉及桌面行为时核实新进程和页面效果，不能仅汇报构建成功。

## 任务、提交与发布

- 按 [Issue tracker](issue-tracker.md) 更新规格、任务状态和依赖；完成时写入真实验证和重要文件链接，有索引时同步。
- 当前会话已授权提交时执行领取与交付提交，否则保留本地记录；不能因此停止已经授权的实现。
- Git 提交格式、正文、隐私与 Standards / Spec 两轴审查统一遵循 [提交规范](commit-conventions.md)，不重复维护另一份要求。
- 每次收尾检查用户可见行为、发布流程或兼容性变化，必要时更新 `CHANGELOG.md`。
- 本技能交付范围为开发、检查与已授权的提交；普通开发不自动触发 tag、Actions 或 Release。
