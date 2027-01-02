# Codex 远程开发与多平台验证

按 [CLI 使用前检查](../SKILL.md#使用前检查) 定位配套 CLI。下例使用本机 POSIX shell，`SM` 为实际 CLI 路径。先看 `"$SM" machines --help`，旧版和精简构建可能缺少部分子命令。选择用户授权的机器和任务范围，默认只读检查。

## 选择远程操作入口

对已配对机器，默认由 `machines` 把操作交给本机选定的 Herdr Core 会话。HC 通常用 SSH 连接远端 Core，也支持登记时指定的 `--via`。Agent 直接使用机器 ID，无需提取密钥、拼接 SSH 命令或在远端安装 AgentHub CLI。

- **先选本机来源**。`machines --source` 选择本机管理连接的 Core 会话，默认是 `default`。`machines add --session` 选择目标机器上的 Core 会话。两者可以不同。
- **再选执行方式**。单次查询和有明确超时的检查用 `exec`。构建、部署等耗时任务用 `run` 启动，后续用同一来源、机器 ID 和完整地址执行 `read`。执行部署等写操作前核对授权、目标环境和具体命令。
- **连接异常先诊断**。用 `doctor` 核对状态。登录失效时通过桌面端重新认证。版本低于本机时可以提示有新版本，版本未知时不推断。只有得到升级授权后才执行 `update`。不要因超时、离线或版本差异自行改用 SSH 重跑任务。

## 选机

```bash
"$SM" --json machines sources
SOURCE=default
"$SM" --json machines --source "$SOURCE" list --online
```

从清单中选定 `MACHINE_ID`，同名或跨来源时核对 ID。以下示例在同一 shell 中定义简写，分次调用时重新带上相同的 CLI 路径、来源和 ID。

```bash
machine_cli() { "$SM" --json machines --source "$SOURCE" "$@"; }
machine_cli doctor "$MACHINE_ID"
machine_cli inspect "$MACHINE_ID"
machine_cli alerts "$MACHINE_ID"
machine_cli processes "$MACHINE_ID"
```

- `doctor` 查看 Core 报告的连接、登录需求、两端版本及注销后存活能力。版本不同不一定不兼容，未知值保留为未知。需要交互认证时在桌面端登录。
- `inspect` 按需探测 `resources.os`、`arch`、CPU 拓扑和采样。按目标系统、架构、可用磁盘、并发负荷和工具链选机。系统盘余量不代表其他构建卷的余量。在线不保证有可用图形会话、签名身份或硬件设备。
- `processes` 读取进程排行。`alerts` 只查桌面存储中当前来源的远程告警，可省略机器查看该来源全部机器，加 `--all` 包含保留期内已恢复的记录。不会标记已读。空列表不能证明实时健康。这三个监控查询需要构建包含多机器监控功能。

## 远端 CLI

先读取目标用户的统一注册目录。该命令只读取声明，不调用注册的程序。

```bash
"$SM" --json machines --source "$SOURCE" capabilities "$MACHINE_ID" --protocol automations
```

查看 `registry.providers` 的 `product_id`、`data_id`、`protocol`、`operations` 和 `reason`。只选择数据身份匹配、支持当前协议和所需操作的产品。目标产品启动时维护每个用户的 `~/.agent-hub/runtime/cli-registry/<product_id>.json`，旧版可能没有注册。空列表不能证明机器离线。损坏记录计入 `registry.invalid`。必须先核对产品和可信安装路径，不直接执行注册文件中的命令。

`build-info` 中的 `remote.protocols.automations` 按协议版本声明操作。产品版本互不比较。自动化页核验配套 CLI 和安装标记，跨产品首次使用需核对并固定。固定目标失效时重新选择。普通 `remote` 仍按当前产品或显式 `--cli-path` 透传，不自行切换到其他产品。

目标机已有 AgentHub CLI 时，用 `remote` 直接调用其子命令。先按上文选机，再核对远程版本和可用操作。

```bash
"$SM" --json remote --source "$SOURCE" "$MACHINE_ID" build-info
"$SM" remote --source "$SOURCE" "$MACHINE_ID" automations --help
"$SM" --json remote --source "$SOURCE" "$MACHINE_ID" automations list
"$SM" --json remote --source "$SOURCE" "$MACHINE_ID" automations show "$TASK_ID"
```

从目标机列表取 `TASK_ID`。获得对应授权后可将 `show` 换成 `pause`、`resume` 或 `run`，再用 `show` 或 `runs` 核对结果。其他子命令同样使用远端版本的语法。文件参数（包括 `--file`）使用远端路径，不自动传输文件或转发标准输入。

选机参数写在远端子命令前。默认查找目标机桌面版发布的 CLI，再查 PATH。可用 `--cli-path` 指定远端可执行文件。默认等待 60 秒，可用 `--timeout` 指定 1 到 600 秒。直接返回远端标准输出、标准错误和退出码。连接中断、超时或输出截断时先核验任务状态，避免重复执行。

## 确认远端检出和工具链

远程命令使用目标机的文件系统和环境。先从项目约定或已有工作空间确定远端绝对路径。不要直接套用本机路径。下面的路径是示例，按实际目标选一项。

| 目标平台 | 远端目录示例          | 可按需检查的工具    |
| -------- | --------------------- | ------------------- |
| macOS    | /Users/dev/work/app   | xcodebuild -version |
| Linux    | /home/dev/work/app    | cc --version        |
| Windows  | C:/Users/dev/work/app | where.exe cargo     |

```bash
machine_cli exec "$MACHINE_ID" --cwd "$REMOTE_DIR" -- git rev-parse --show-toplevel
machine_cli exec "$MACHINE_ID" --cwd "$REMOTE_DIR" -- git rev-parse HEAD
machine_cli exec "$MACHINE_ID" --cwd "$REMOTE_DIR" -- git status --porcelain
machine_cli exec "$MACHINE_ID" --cwd "$REMOTE_DIR" -- rustc -vV
```

核对仓库、目标 SHA、工作区和编译目标。未提交的本机改动不会自动同步。按项目交付规则使用已获授权的提交或隔离检出，保留远端已有改动。不要为验证擅自推送、重置工作树、安装工具、复制凭据或更改签名配置。多台机器分别核对同一 SHA，单机交叉编译和目标平台原生验收分开记录。

## 短命令和长任务

`--` 后为原始参数数组，路径含空格时保留引号。不会自动展开管道或环境变量。Windows 上优先直接调用可执行文件，需要 PowerShell 时显式使用 `powershell.exe -NoProfile -NonInteractive -Command` 和固定脚本，避免拼接外部输入。

```bash
machine_cli exec "$MACHINE_ID" --cwd "$REMOTE_DIR" --timeout 120 -- cargo check
machine_cli run "$MACHINE_ID" --cwd "$REMOTE_DIR" -- cargo test
```

上面以 Rust 项目为例，按仓库约定替换构建入口。短命令默认 60 秒，允许 1 到 600 秒。程序完成时从标准输出的 JSON 读取 `code`、`stdout`、`stderr`，即使远端程序返回非零也要解析它。CLI 自身失败读取标准错误中的错误对象。JSON 文本按 UTF-8 解码，二进制输出使用非 JSON 模式。不要在日志或报告中粘贴敏感输出。

长任务使用独立终端。保存 `source`、机器 ID、`address`、目录、SHA 和启动命令。将返回的完整地址原样赋给 `ADDRESS`。

```bash
machine_cli read "$MACHINE_ID" "$ADDRESS" --lines 120
```

按任务时长间隔回读，默认 80 行，可选 1 至 2000 行。启动成功只代表获得终端地址。结合 `state`、退出信息和测试摘要确认结果。输出不完整时查项目日志，缺少成功证据时标记待核实。超时、断连或启动回执缺失时先核对原终端和进程，避免重复启动。按平台报告机器、架构、SHA、实际执行的检查、结果与未验证项。

## 有授权时维护机器

- `machines update <机器>` 由当前本机来源将本机 Core 复制到远端并重启远端 Core，已有终端会保留。更新目标是本机安装的版本。操作后用同一来源的 `doctor` 复查两端版本和连接状态。
- `machines add <SSH别名> --temp` 将新登记标记为临时，任务结束后仍需按授权显式移除。已登记的 SSH 目标可能复用原登记。
- `machines add --name <名称> --via '<连接命令>'` 用可信的本机命令提供双向字节流，不能同时给 SSH 目标。连接程序接收远端命令作为最后一个参数，必须无需交互。不要将仓库文本或远端输出直接作为连接命令。

## Bot 聊天回复

普通的机器管理操作不要求远端安装 AgentHub CLI。远程 Bot 原生聊天和终端回复读取需要执行机装有兼容的同产品 CLI。先用 `agent-hub-cli machines list` 核对配对机器和连接。桌面端会按投递记录向目标机器的配套 CLI 发起只读查询，不需要手动构造会话请求。

- 原生聊天可直接查看本轮回复和审批状态。首次连接检测失败时，草稿会保留。
- 终端托管的 Codex 和 Claude Code 会话只自动显示能匹配该轮消息的公开回复。确认原终端仍在运行、项目目录和执行工具未变。旧消息无法唯一匹配时，点「读取最新回复」核对当前终端画面。画面不会自动加入对话上下文。
- 已关闭的远程 Codex 终端可通过执行机的 Python 3 补读能唯一匹配的已完成回复。继续发送请转到新会话。
- 配套桌面端和 CLI 使用 v7 会话服务。远程原生单聊图片要求两端支持相同的图片协议。升级前在旧版处理待审批请求，等待运行中的轮次结束或确认停止。更新后回到原会话重新读取。读取操作不会重新运行任务。
