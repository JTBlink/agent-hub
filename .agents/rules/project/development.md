# 开发指南

代码设计、SOLID 原则与模块边界见[开发规范](coding-standards.md)，文件拆分触发线见 [文件体量与模块拆分规则](module-size.md#文件体量上限)。

GitHub 登录配置与网页品牌维护见 [OAuth App 操作流程](github-oauth-setup.md)。

安装 Node.js 22、Rust stable、平台 Tauri 2 依赖，然后在仓库根目录运行：

```bash
npm ci
npm run app:dev
```

`npm run app:build` 构建当前平台安装包。macOS 本地调试包可用 `npm run tauri -- build --debug --bundles app`。所有打包入口自动编译 `agent-hub-cli`；不要绕过包装脚本直接构建发布包。

命令、产物目录、安装步骤与自动清理范围见[编译、打包与安装](build-and-install.md)。

## CLI 自动更新约定

- 开发与交付必须使用项目入口：`npm run cli:build`、`npm run cli`、`npm run cli:install`、`./agent-hub.sh install --dev [debug|release]`，以及 `npm run app:dev`／`./agent-hub.sh dev`。编译成功后校验产物并自动发布到 CLI bridge，无需再手工安装。直接 `cargo build` 不执行 Node 编译钩子，不能作为本机 CLI 已更新的交付证据。
- `dev` 启动时先构建、验证和发布配套 CLI，再启动 Tauri；同时更新桌面可执行文件旁的 CLI，防止桌面启动后重新发布旧副本。发布失败时停止启动并报告原因，不得静默沿用旧 CLI。
- `~/.agent-hub/bin/agent-hub-cli` 是经过验证的独立副本；PATH 中经本仓库 `install --dev` 建立的开发软链接跟随本次成功构建的产物。自动更新只调整已存在且属于本仓库构建目录的软链接，保留普通文件和其他项目链接；不擅自创建 PATH 入口。
- 跨架构产物只用于目标平台，不覆盖本机 CLI；本机架构或可在本机运行的 universal 产物才允许自动发布。编译失败不发布；发布失败返回失败，版本戳只在新副本通过验证后写入。
- 相同 `VERSION` 的重编译也按内容更新。桌面启动会校验并可能重新发布配套 CLI。使用匹配的桌面构建，启动后再核对实际入口与构建身份，验证新命令的 `--help` 和代表性只读操作。JSON 模式的 stdout 只输出命令结果，构建发布提示写入 stderr。
- CLI 派生的常驻进程需独立验收。以[监控采集器](../../../docs/architecture/fleet-monitor.md#采样与提醒)为例，核对 HC 启动标签、实际端点的协议与实现修订，并从桌面读取新采样。升级回归覆盖[标签正确但端点不兼容、同协议旧实现](../../../src-tauri/src/core/fleet_monitor/tests/worker.rs)。本机采集协议与远端 Core 版本分别判断。
- 配置格式升级前，先确认旧进程已停止、当前运行实例能识别新格式，再执行本地迁移。涉及桌面行为时重启到已验证的新构建，按[桌面调试流程](webview-debugging.md#从现象定位到运行实例)复验原页面和操作。

产物目录、可覆盖范围和操作命令见[编译、打包与安装](build-and-install.md#cli-自动更新)。

## CLI 文档与技能同步

`agent-hub-cli` Skill 描述的是同一提交构建出的 CLI，源文件在 [products/skills/cli](../../../products/skills/cli/)。修改 CLI 的命令、参数、输出或行为时，在同一次提交中更新这里的 `SKILL.md` 与受影响的参考，提高 Skill 版本，并用实际 CLI 验证示例。

构建把该目录内嵌进桌面和 CLI。桌面启动和 `npm run cli:build` 会把内嵌副本发布到数据目录的 `cache/bundled-skills/agent-hub-cli`，技能库以本地来源跟随它。技能库副本已跟随内置副本时，发布后运行 `agent-hub-cli skills update agent-hub-cli` 并读回版本。技能库中没有该 Skill 或副本仍登记为其他来源时，先在桌面的管理 Skill 卡片安装或更新一次，由它改为跟随内置副本。`AGENT_HUB_BRIDGE_DIR` 重定向发布位置时不发布 Skill。

公开内容仓库的 `skills/productivity/agent-hub-cli` 是只读镜像，供未安装桌面应用的用户使用，只在[应用发版时同步](product-development.md#同步-cli-skill-镜像)。其他公开 Skill 和任务模板仍在内容仓库维护，随应用更新时走[快照更新流程](product-development.md#更新内置-skills-与自动化任务)。

## 构建产物保留规范

- **每个目标只保留一份最新可用产物。** 按产品的独立构建目录、架构、debug/release 和编译／检查／测试模式分别保留最近一次成功构建。旧 feature、rustflags 或 Cargo 配置不得各留一份历史副本。相同版本重编也按此规则淘汰旧产物。
- 安装包按产品名称、架构及格式保留最高版本号的一份，同版本保留最近构建；清理旧包时同时清理签名。重编旧版本不能淘汰更高版本。
- 应用及集成测试二进制、对象文件与 fingerprint 一并淘汰；每个当前 crate 的增量缓存只保留最新完成的工作目录和编译 session，清理历史及遗留 working session，失败构建不得挤掉最近成功缓存。共享第三方依赖与工具链按复用资源单独管理。
- Cargo 失败产物仅在可确认其目标且已有更新的成功构建时回收。能从 fingerprint 读取编译模式时，成功构建须匹配该模式。旧布局仅回收与失败 fingerprint 的目标和哈希匹配的输出。保留无法按包归属的共享构建脚本增量缓存。
- Cargo 嵌套输出中，库被引用时保留归档，并用成功归档成员或 Mach-O 链接调试信息淘汰其中可证实已废弃的对象文件会话。引用不明时保留对象文件。
- 规划和删除前核对运行中的可执行文件，按路径和文件身份保留其构建单元。硬链接按设备号和 inode 识别。Linux 同时用 `/proc/<pid>/exe` 识别启动路径已移除或替换的进程映像。
- 项目自身在 Cargo 嵌套目录中的构建脚本保留每种编译配置的最新成功产物，并通过 fingerprint 依赖保留仍被其他目标或架构引用的脚本和生成文件。同一轮清理以仍保留的嵌套构建单元追踪引用，回收只被已淘汰单元引用的过时依赖。
- 桌面、CLI、示例或测试的保留 fingerprint 仍引用旧 `app_lib` 时，沿依赖指纹保留对应库及其构建脚本。替代库需要成功 fingerprint 和对应输出。旧 Cargo 布局的应用库、同哈希输出和 fingerprint 成组处理，先删除输出，最后删除 fingerprint。
- 清理覆盖桌面 crate 和第一方 `agent-hub-core` 库。同一来源的 Core 产物按编译模式比较，识别旧版与嵌套 Cargo 布局，以成功 fingerprint 和实际库输出确认替代关系。跨架构检查保留产物的 fingerprint 依赖，保留仍被引用的旧库及其生成文件。Core 对象文件按成功归档记录的编译会话清理，保留来源或引用无法核实的缓存。
- 嵌套 Core 构建脚本的运行单元沿 fingerprint 依赖归属到编译脚本，归属不明时保留。
- 旧 Cargo 布局的 `deps/` 按目标名和哈希把二进制、对象文件、依赖描述和 fingerprint 作为一组。任一待淘汰成员仍在使用或在本轮开始后更新时，保留整组，待进程退出或写入结束后补跑。
- 旧 Cargo 布局的 `examples/` 产物按成功 fingerprint 淘汰。旧记录已缺失时，只有在新版布局已有同目标、同构建类型的成功输出且旧文件带有依赖信息时，才回收旧的哈希产物。运行中的示例及同批文件继续保留。
- 增量缓存以有实际输出的已完成会话作为替代依据。空目录和无法识别的条目保留。旧缓存混有不明文件时，只回收可识别的过时会话及对应锁文件。插件和其他包的 fingerprint 只提供引用证据，引用到的第一方产物一并保留。
- 增量会话按非空编译输出的修改时间比较，目录时间可能随维护操作改变。时间并列时保留。Core 增量目录可能对应不同来源或编译模式，仅在最新完成会话的 `metadata.rmeta` 与唯一成功库的元数据为同一文件时，清理该工作目录内的旧会话和遗留 working 会话。
- 删除前复核规划所用的成功标记。标记缺失、被更新或替换时重新规划。安装包与已存在的签名成组回收，任一项仍受保护时留待补跑。
- 打包、CLI 构建／安装和综合检查入口成功后自动清理。第一轮保护本次构建开始后更新的文件，随后以新的时间边界重新规划，回收其中已被替代的产物。发现并行 Cargo／Rust 编译或扫描期间产物变化时，实际清理自动等待并重新规划，最长等待五分钟。
- 每次提交前，在本次验证完成后运行 `npm run app:prune`，包括未重新编译的提交。实际清理等待超时或无法核实进程时返回非零。超时后待编译结束再补跑，进程检查失败先恢复检查。直接运行 Cargo、失败构建和开发热更新也在编译结束后使用该命令。
- 维护清理时先用 `npm run app:prune -- --dry-run` 核对范围，再实际清理并复跑实际清理及预览，确认均为 0 项。并行构建导致候选变化时，待编译结束重新取样，以实际删除结果为准。统计文件回收量时按文件身份去重，只计入所有硬链接均已删除的文件。另报同一卷的可用空间实测差值。
- 有明确空间预算时，按目标目录清理后的实测物理占用验收，硬链接按文件身份去重。复跑为 0 后仍超预算时，按构建单元统计占用，核对最大的保留归档、对象文件批次和依赖指纹。达标需要调整保留范围时，记录剩余差额并核对已有授权。使用文件系统透明压缩时，在同卷用副本验证内容、权限和修改时间，跳过打开文件及共享硬链接，压缩后复测物理占用。临时目录只清理已确认属于当前检出、已结束且无人使用的产物。
- 清理独立产品目录时指定 `npm run app:prune -- --product <product>`。使用自定义 `CARGO_TARGET_DIR` 的构建沿用原目录配置执行清理。
- 多个 worktree 复用 Cargo 目标目录时，构建脚本可能保留原检出的绝对路径。若移除检出后构建仍去旧路径读文件，先确认目标目录无人使用，并核对错误指向的包。只清理该目标目录内受影响的包缓存，再从实际候选检出重跑验证。
- 成功构建桌面应用后，回收同一产品旧配置摘要下已有替代的架构和编译配置。跨配置比较安装包版本，保留最高版本及仍无替代的格式或架构。开发入口在配套 CLI 验证后先清理当前构建目录，正常退出后再清理旧配置。
- 正式发布验收通过后，删除验收下载、临时解包、历史候选包及重复副本，并运行 `npm run app:prune -- --latest-release-only`。此模式按产品只保留本机 release 构建目录中的最高安装包版本及配套签名。GitHub Release 保存正式附件，本地不设发布产物备份目录。按[发布流程](release-flow.md#6-下载并验收)核对清理结果。
- 每轮删除前复核进程、活跃产物和更新时间，不跟随目录软链接。自动清理失败时保留原构建退出状态，并单独报告清理结果。预览仅读取候选且不等待。临时检查产物仍适用同一规范。

## 检查

```bash
npm run version:check
npm run docs:check
npm run format:check
npm run lint
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

Rust 单元测试使用临时目录；需要网络仓库的 tag 测试默认忽略，显式配置测试 fixture 后才运行。包内 `agent-hub --smoke` 验证隔离数据库初始化和重开，不启动 UI。

本地默认数据位于 `~/.agent-hub`，不自动迁移其他应用数据。不要把运行数据、截图中的个人信息或访问令牌提交到仓库。

桌面版以根 `VERSION` 为准。用 `npm run version:set -- <version>` 更新，或用 `npm run version:sync` 同步现有版本。CI 的版本检查验证各清单和锁文件。SDK 独立选版，见 [SDK 发布规范](sdk-release.md)。
