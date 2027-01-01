# 编译、打包与安装

以下命令均在仓库根目录执行。桌面与 CLI 共用 Rust core，桌面打包入口会先构建前端和配套 CLI，再调用 Tauri 打包。

## 环境准备

- Node.js 22、npm、Rust stable（包含 Cargo）。
- macOS：安装 Xcode Command Line Tools；生成 DMG 需在 macOS 上执行。
- Windows：安装 Visual Studio C++ Build Tools、Windows SDK 和 WebView2。
- Linux：安装目标发行版的 Tauri 2 系统依赖，包括 WebKitGTK 4.1 开发库及对应打包工具。

平台支持与依赖详情见[平台说明](../../../docs/release/platform-support.md)。

```bash
npm ci
npm run version:check
```

## 常用命令

| 目的             | 命令                                           | 结果                                           |
| ---------------- | ---------------------------------------------- | ---------------------------------------------- |
| 桌面开发         | `npm run app:dev`                              | 自动更新配套 CLI 后启动 Vite 与 Tauri 开发窗口 |
| 只构建前端       | `npm run build`                                | 类型检查后输出到 `dist/`，不生成安装包         |
| 当前平台安装包   | `npm run app:build`                            | release 安装包及配套 CLI                       |
| macOS 调试应用   | `npm run tauri -- build --debug --bundles app` | debug `.app`                                   |
| 运行 CLI         | `npm run cli -- --help`                        | 编译并运行开发 CLI                             |
| 编译 CLI         | `npm run cli:build`                            | debug CLI                                      |
| 编译 release CLI | `npm run cli:build -- --release`               | release CLI                                    |
| 安装 CLI         | `npm run cli:install`                          | Cargo 安装 CLI，默认放到 Cargo bin 目录        |
| 全量应用测试     | `npm run app:test`                             | 前端测试成功后运行 Rust 测试                   |
| 静态检查         | `npm run app:lint`                             | ESLint、Rust 格式和严格 Clippy 检查            |

Unix 也可执行 `./agent-hub.sh build`；Windows 可执行 `agent-hub.bat build`。参数继续传给 Tauri，例如 `npm run app:build -- --bundles dmg`。默认构建本机架构；显式目标通过 `--target <triple>` 指定，并需事先安装相应 Rust target 和原生工具链。

请使用项目包装入口打包，使 sidecar 与桌面版本一致。普通本地打包不会创建 Git tag 或发布 Release；签名、更新器与正式发布见[发布流程](release-flow.md)。

macOS 开发启动会生成完整的 `.app`，使用本机 ad-hoc 签名并验证包内资源，
让系统识别开发应用的文件访问请求。首次通过内嵌终端访问下载目录时，需由
用户确认系统提示；已有拒绝记录在“隐私与安全性 → 文件与文件夹”中管理。
此流程不授予完全磁盘访问，也不修改系统隐私数据库。开发签名随重编译变化，
系统可能要求重新授权；安装版与开发版应按实际运行的应用核对权限。

macOS 本地安装未签名的应用时，安装脚本为每个产品复用本机自签名证书。证书和私钥保存在 `~/Library/Application Support/<应用标识>/local-signing/`，请勿共享或提交。已签名的应用仅校验，不替换签名。首次从临时签名升级时，可能需要在「录屏与系统录音」移除旧条目，再拖入访达选中的应用。

## 产物位置与安装

默认 Cargo 构建目录为 `src-tauri/target/`：

- CLI：`debug/agent-hub-cli` 或 `release/agent-hub-cli`，Windows 带 `.exe` 后缀。
- 桌面安装包：`release/bundle/`；debug 打包在 `debug/bundle/`。
- 指定 `--target` 后，在构建目录与 profile 之间增加目标架构目录，例如 `src-tauri/target/aarch64-apple-darwin/release/bundle/`。
- 默认本机开发和调试打包的配套 CLI 共用 `target/debug`。正式发布及显式指定目标（含 Universal）的配套 CLI 仍使用目标架构目录。
- sidecar 暂存于 `src-tauri/binaries/`，由脚本生成，不手动维护。

### macOS 一键安装或升级

```bash
./agent-hub.sh install
./agent-hub.sh install --product personal
```

`install` 在本机编译 release 版应用和配套 CLI，直接生成并安装 `.app`。默认路径为 `/Applications/AgentHub.app`，需要对安装目录有写权限。使用 `--product` 时按产品名称和应用标识区分版本。

安装前脚本核对新包标识、版本和 CLI 构建信息。缺少完整包签名时调用 [signLocalApp](../../../scripts/app/local-signing.mjs)，复用该产品的本机自签名证书，已有包签名时保留原签名。严格校验通过后，请求同产品的已安装实例正常退出。退出超时或目标是同名的其他应用时停止安装。替换时暂存旧应用，CLI 更新失败时回退应用，成功后删除整个旧包。项目、设置和终端数据保持原样。安装完成后按需打开新版。

脚本更新应用的 CLI bridge。标准版还会通过 Cargo 更新由当前仓库安装的 `agent-hub-cli`。没有 PATH 入口时在 Cargo bin 目录创建指向应用内 CLI 的链接，已有本项目的开发链接会切换到安装版。其他来源的普通文件和链接会保留并给出提示。如果 bridge 发布成功后 PATH 更新失败，应用回退时不会覆盖已发布的 bridge。按错误提示检查 PATH 目标目录、权限或 Cargo 的错误，修复后用相同产品参数重试安装，确认应用与 CLI 版本一致后再使用。

#### 在同架构的另一台 Mac 安装

两机共用一个桌面构建，记录产品、版本、架构、提交、未提交改动和编译时间。原始构建目录中的包可能尚未签名，用 `ditto -c -k --keepParent` 打包构建机安装后的完整应用。目标机核对归档 SHA-256 后用 `ditto -x -k` 解包，调用同一提交的 [installBundle](../../../scripts/app/install-macos.mjs) 安装并更新配套 CLI。两端安装流程均执行严格验签，无需另行验签。

按[运行实例检查](#核对-macos-实际运行的安装版)逐机回验。标准版在两机分别执行以下命令，将输出保存为 `build.sha256` 和 `target.sha256`。两端命令均成功且 `diff -u build.sha256 target.sha256` 无差异，才确认普通文件内容一致。定制产品替换应用路径和 CLI 入口。

```bash
(
  set -e
  export LC_ALL=C
  cd /Applications/AgentHub.app
  cmp Contents/MacOS/agent-hub-cli "$HOME/.agent-hub/bin/agent-hub-cli"
  find -s Contents -type f -exec shasum -a 256 {} +
)
```

按[安装时的 PATH 处理方式](#macos-一键安装或升级)核对实际入口。分发的 CLI 用 `cmp "$HOME/.agent-hub/bin/agent-hub-cli" "$(command -v agent-hub-cli)"` 比对。Cargo 另行编译的 CLI 核对构建信息并单独报告。其他来源的入口保留并说明。仅凭构建信息相同不能认定文件一致。

本地签名报告 `no identity found` 时，保留旧安装和签名材料，核对签名环境，或使用上述已验签的包。不要复制私钥、重建已有身份或跳过验签。切换签名身份后，按实际运行路径复核系统权限。

#### 核对 macOS 实际运行的安装版

同一产品可能同时安装在 `/Applications` 和 `~/Applications`。首次安装到其中一个目录时，另一个目录的旧进程可能接管启动请求。安装前记录正在运行的应用路径。安装后用目标应用的绝对路径打开，核对实际进程路径，并分别读取包内 CLI 和 bridge 的 `--json build-info`。确认 `product_id`、`version`、`config_hash` 和 `base_commit` 一致，且基础提交与本次验收 SHA 相符。

若旧进程仍在运行，从仓库根目录调用 [stopInstalledMacApp](../../../scripts/app/stop-dev.mjs) 请求该产品正常退出，确认退出后再启动目标应用并复核。退出超时时保留现场并报告。标准版可用以下命令检查。

```bash
ps -Ao pid,comm | grep '/Applications/AgentHub[.]app/Contents/MacOS/agent-hub$'
/Applications/AgentHub.app/Contents/MacOS/agent-hub-cli --json build-info
~/.agent-hub/bin/agent-hub-cli --json build-info
```

只生成安装包或需要自定义 Tauri 参数时用 `./agent-hub.sh build`。macOS 也可打开 DMG，将应用拖入 Applications。Windows 和 Linux 的 `install` 仍只打包，随后运行安装程序或安装 deb/rpm、使用 AppImage。

Unix 开发环境只更新 CLI 时可执行：

```bash
./agent-hub.sh install --dev
./agent-hub.sh install --dev release
```

这会构建 CLI，将 Cargo bin 目录中的 `agent-hub-cli` 链接到本仓库产物，并更新 `~/.agent-hub/bin/agent-hub-cli` bridge。已有普通文件或指向其他位置的链接会被拒绝覆盖。`AGENT_HUB_CLI_BIN_DIR` 和 `AGENT_HUB_BRIDGE_DIR` 可调整安装位置。此入口固定使用本仓库的 `src-tauri/target/`。

`./agent-hub.sh dev` 会在编译并验证成功后自动更新当前产品的开发软链接；普通文件仍不会覆盖，开发启动明确允许把已有 `agent-hub-cli` 软链接切换到本次构建产物。

## CLI 自动更新

项目入口编译 CLI 成功后会自动验证并更新 `~/.agent-hub/bin/agent-hub-cli` 与版本戳；已有的本仓库开发软链接也会指向本次产物。创建指向开发产物的 PATH 软链接使用 `install --dev`。普通文件、其他项目的软链接保持原样，不会被自动覆盖。

```bash
npm run cli:build                       # debug 编译并更新本机 CLI
npm run cli:build -- --release          # release 编译并更新本机 CLI
npm run cli -- --help                   # 先编译、更新，再执行 CLI
./agent-hub.sh dev                      # 停止旧开发实例，更新 CLI 后启动 Tauri + React
```

Unix 下 `./agent-hub.sh dev` 与 `npm run app:dev` 会先核实当前仓库的旧开发进程及工作目录，发送终止信号并等待退出，3 秒后仍未退出则强制结束。macOS 上，如果系统或用户 Applications 目录里运行着相同产品的安装版，则先请求它正常退出，避免单实例机制把开发启动转交给旧窗口。安装版拒绝退出或等待超时时，开发启动停止。其他产品和检出目录的进程不参与停止。前端端口被其他服务占用时正常报错，不按端口强杀进程。

`npm run tauri -- dev` 直接进入 Tauri 构建。需要先停掉旧实例时，使用 `npm run app:dev` 或 `./agent-hub.sh dev`。dev 启动阶段会同时更新 bridge 和 PATH 中当前产品的开发软链接；长驻会话中的 Tauri 热更新不等于重新编译 CLI，修改 CLI 后可执行 `npm run cli:build`，或重新启动 dev。

dev 入口通过 `AGENT_HUB_DEV_CLI` 将桌面重启绑定到当前产品已准备的 sidecar。普通 Cargo 构建即使替换共享的 `target/debug/agent-hub-cli`，也不会改变该会话发布 CLI 的来源；发布仍检查版本与完整产品身份，来源缺失时明确失败。

发布条件、同版本重编译、输出约定和运行实例验收见 [CLI 自动更新约定](development.md#cli-自动更新约定)。

`AGENT_HUB_BRIDGE_DIR` 可指定发布目录；`AGENT_HUB_CLI_BIN_DIR` 或 `CARGO_HOME/bin` 决定已有开发软链接的位置。

## 自动清理与缓存复用

以下项目入口会自动清理历史产物：

- 桌面打包成功后；`./agent-hub.sh dev` 和 `npm run app:dev` 在配套 CLI 验证后、启动桌面编译前清理一次，开发会话正常退出后再清理一次。
- CLI 编译、安装成功后；`npm run cli` 成功运行并退出后。
- `app:test`、`app:lint` 全部成功后。
- `./agent-hub.sh install --dev` 复用 CLI 构建入口的清理逻辑。

应用、增量缓存、依赖和安装包的保留范围见[构建产物保留规范](development.md#构建产物保留规范)。

共享第三方依赖、build-script 输出与工具链继续复用，不作为应用历史版本清空。CLI 安装显式复用项目构建目录，避免每次使用临时目录重编依赖。

失败或被信号中断的构建、开发热更新和直接运行 `cargo build/test/clippy` 时，在编译结束后运行清理。每次提交前和正式发布验收后也要执行清理。实际清理遇到并行编译或扫描期间产物发生变化，会等待并重新扫描，最长等待五分钟。超时或进程检查失败时，手动清理返回非零。自动入口单独报告清理结果，继续使用原构建退出状态。

手动维护命令如下：

```bash
npm run app:prune -- --dry-run  # 只预览
npm run app:prune              # 清理历史产物，必要时自动等待并重试
npm run app:clean              # 删除全部 Cargo 构建缓存，下次需要重新编译
```

默认入口支持 `CARGO_TARGET_DIR`；CLI 构建/安装也支持 `--target-dir <目录>`，显式参数优先于环境变量。相对目录从仓库根目录解析。清理目标与 CLI 实际编译目录一致。

### 构建缓存维护提示词

> 按[构建产物保留规范](development.md#构建产物保留规范)维护当前项目缓存，验证清理已收敛并报告实测占用。发现可复现的清理缺陷时补回归测试、修复并验证，按当次授权交付。

## 常见问题

- **找不到 Cargo**：安装 Rust stable，并确保 `cargo`、`rustc` 在 PATH 中。
- **前端检查失败**：先执行 `npm run build` 查看具体错误；该阶段失败不会继续打包。
- **缺少 sidecar**：通过 `npm run app:build` 或 `npm run tauri -- build` 重新构建。
- **缓存持续增长**：先用 `app:prune -- --dry-run` 查看候选，编译空闲后执行 `app:prune`。当前依赖缓存仍占空间是预期行为；历史应用、安装包和增量 session 应被淘汰。确需彻底重建时使用 `app:clean`。
- **跨平台构建失败**：Rust target 不能替代目标平台的 SDK、链接器和打包工具。优先在对应平台构建并验收。

## 标准版与个人版

默认构建标准版；显式选择 `personal` 构建个人版。个人版不包含 Herdr 集成，普通终端、原生 Agent 启动及其他公共能力保留。产品与 `debug`／`release` 是两个独立维度。

```bash
./agent-hub.sh build                                      # 标准版 release
./agent-hub.sh build --product standard --debug            # 标准版 debug
./agent-hub.sh build --product personal --debug --bundles app
./agent-hub.sh dev --product personal                   # 个人版开发环境
./agent-hub.sh install --dev debug --product personal   # 个人版开发 CLI
npm run build -- --product personal                     # 只构建个人版前端
npm run cli:build -- --product personal                 # 编译个人版 CLI
```

`--product` 可放在命令前或后；Windows 的 `agent-hub.bat` 与 npm 入口使用相同解析规则。`products/standard.json`、`products/personal.json` 是公开示例，可通过产品配置文件路径选择其他组合。内置产品的能力由 `products/features.json` 的 `products` 映射指定，外部定制产品在自身 JSON 中填写 `features`。例如加入 `github` 或 `gitlab`，即可在构建时分别启用相应的桌面、CLI 和前端集成。修改后使用对应产品配置重新构建。

| 内容                         | 标准版                                                     | 个人版                                        |
| ---------------------------- | ---------------------------------------------------------- | --------------------------------------------- |
| 产品 ID                      | `standard`                                                 | `personal`                                    |
| 应用名称                     | AgentHub                                                   | AgentHub Personal                             |
| 应用 identifier              | `com.jtstudio.agenthub`                                    | `com.jtstudio.agenthub.personal`              |
| 默认开发端口                 | 1420                                                       | 1421                                          |
| Cargo 输出根目录             | `src-tauri/target/`                                        | `src-tauri/target-products/<产品与配置摘要>/` |
| 前端、类型检查、sidecar 暂存 | `node_modules/.cache/agent-hub/products/<产品与配置摘要>/` | 同一父目录下的独立产品子目录                  |
| 默认用户数据及技能内容       | `~/.agent-hub/`                                            | `~/.agent-hub-personal/`                      |
| CLI bridge                   | `~/.agent-hub/bin/`                                        | `~/.agent-hub-personal/bin/`                  |

定制产品可用 `cliName` 设置随包交付、bridge 发布及开发安装使用的命令名。Agent Flow 发布到 `~/.agent-hub-agent-flow/bin/agent-flow-cli`（Windows 文件名带 `.exe`）。发布路径由产品 ID 和 CLI 名称决定，同一产品重新构建会更新该路径的副本。运行 `npm run cli -- --product agent-flow --help` 可直接调用；使用 `npm run cli:install -- --product agent-flow` 安装后，可把命令输出的安装目录加入 PATH。应用为自动化提供 `AGENT_HUB_CLI` 绝对路径。外部脚本如果写死了旧路径，需要切换到产品的命令或安装路径。Cargo 内部目标名为 `agent-hub-cli`。

运行产品的 `build-info` 命令可查看实际产品 ID、功能集合、配置摘要与基础提交。CLI bridge 同时验证版本和产品构建信息，相同版本号不代表可以互换。个人版开发 CLI 不覆盖标准版的 PATH 入口。

设置 `CARGO_TARGET_DIR` 时，标准版沿用该目录，其他产品使用其同级的 `<目录名>-products/`，避免共用根可执行文件或被标准清理影响。共享 Cargo 下载缓存不改变产品输出隔离。

`dataId` 决定稳定的运行数据身份，默认使用产品 ID。Agent Flow 与标准版都使用 `~/.agent-hub/` 保存应用数据，Agent Flow 的 CLI 仍发布到 `~/.agent-hub-agent-flow/bin/agent-flow-cli`。配置摘要决定构建产物身份。更改某产品的功能集合不清空数据，也不自动迁移标准版资料。已有项目、外部 Agent 登录和系统资源仍按用户明确操作访问；隔离不等于复制整个系统环境。
