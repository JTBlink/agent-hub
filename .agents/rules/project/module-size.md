# 文件体量与模块拆分规则

规则依据见 [ADR-0006](../../../docs/adr/0006-file-size-and-reuse-conventions.md)。

## 文件体量上限

- React/TypeScript 页面文件建议不超过 400 行；超过 600 行必须拆分，超过 800 行禁止继续新增功能。
- Rust 领域模块建议不超过 500 行；超过 800 行必须按职责拆分。
- 单个函数建议不超过 50 行；超过 80 行需要说明为什么不能拆分。
- 单个组件只负责布局与组合；数据读取、转换、交互流程和领域判断分别下沉到 hook、`src/lib` 或 Rust module。

这些是拆分触发线，不要求一次性重写历史代码。新增或修改功能时，优先把触碰到的职责迁移到新模块。

## SOLID 落地规则

SOLID 的具体落地规则统一见[开发规范](coding-standards.md)。当前 Agent 目录规则由 `core/tool_adapters.rs` 管理，前端 bindings 位于 `src/lib/tauri.ts`；需要新抽象时以实际实现与调用方为依据。

## 复用优先级

1. 先复用领域类型、path resolver、扫描器和现有 command。
2. 再抽取纯函数或小组件；重复出现两次先记录，第三次必须抽取。
3. 只有语义和生命周期都不同，或抽取会引入更高耦合时，才允许局部实现，并在代码注释中说明边界。
4. 禁止复制 Agent 路径、作用域标签、诊断文案和安装安全校验；统一从单一来源生成。

## UI 文件拆分建议

页面壳保留页面级状态和组合；路由入口在 `src/App.tsx`。列表行、详情面板、空状态、弹窗和来源向导按职责拆分。共享展示规则放在 `src/lib/` 的纯函数，共享 Tauri 调用放在 `src/lib/tauri.ts`。

## 验证要求

- 拆分或复用后必须保留原有行为测试，并为新增边界添加回归测试。
- Rust 运行 `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 和相关集成测试。
- 前端运行 `npm run build`、`npm run lint` 和 `npm run test -- --run`。
- `git diff --check` 不得有空白错误。
