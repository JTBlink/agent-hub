# 终端架构与桌面基准

桌面端用 xterm.js 显示终端。安装 Herdr Core 时，普通 Shell 和 Agent 标签在 Core 中运行。内嵌 Shell 入口使用 Rust 的 portable-pty。两类终端的创建、挂接和退出规则见[领域上下文](../../CONTEXT.md)与 [Herdr 架构](herdr.md)。任务与终端的首期执行记录见 [Issue #230](https://github.com/JTBlink/agent-hub/issues/230)。

- [终端组件](../../src/components/terminal/)负责标签、窗格、焦点、尺寸和输出消费。[Tauri 终端命令](../../src-tauri/src/commands/terminal.rs)校验窗口及工作区归属，并将进程与 I/O 交给 [Rust 终端模块](../../src-tauri/src/core/terminal/)。
- 输出通过带序号的 Tauri Channel 传递；xterm 确认消费后释放在途预算。输出解析保留原始 ANSI 和 UTF-8 字节。输入、尺寸调整与关闭独立于输出消费。
- 当前工作树可创建或挂接终端。切换工作树时回收旧的内嵌 PTY 和 Core 查看器，Core 进程按共享会话生命周期保留。
- 拖动顶部终端标签可调整顺序，当前选中标签和运行中的进程保留。HC 标签在同一个共享 Space 内排序并写回 Herdr 布局，本地标签顺序保存到终端布局。

## 快捷工具栏

终端内容区右侧的工具栏在项目和工作树之间复用。可为同一 Agent 固定多个入口。每项用独立 ID 保存名称、图标、显隐、顺序、启动方式及可选方案 ID。右侧快捷入口与标签栏「+」共用终端创建接口，安装 HC 时均通过 HC 在当前工作树启动。旧的内嵌终端设置按「优先使用 HC」执行，仅缺少 HC 时使用内嵌 PTY。原有 Herdr 设置按「仅使用 HC」执行。默认方案在启动时解析，固定方案缺失时入口显示不可用。

`user-config/terminal-toolbar.json` 保存已应用配置。首次读取旧安装时根据可用 Agent 派生默认项。保存使用修订校验和原子替换，沿用统一 Git 自动备份、云同步与版本恢复。同步与恢复后重新读取配置。项目路径、凭据、编辑草稿和终端会话留在各自原有存储范围。

在「快捷工具栏」窗口顶部切换「全局」和「项目」。项目页显示当前工作树、项目专用指令和已设置的覆盖。点击「添加覆盖」选择已有指令并修改当前项目的字段。保存只应用当前范围，切换前会提示处理未保存的更改。项目配置见[快捷指令工作树格式](agent-launch.md#启动契约)。

保存快捷指令或编辑工作树的 `.agent-hub/shortcuts.json` 后，工具栏和项目页会刷新。普通文件编辑器与项目快捷指令共用工作树文件保存通知。已打开的干净文件按项目、工作树和文件路径重读，读取中的文件会补读最新内容。缺少原指令的覆盖显示在项目页的未生效提示中，工具栏也会略过同 ID 的默认入口。项目快捷指令有未保存草稿时，保存会先合入改过的字段并让用户在当前窗口核对。

全局和项目中的「运行方式」使用相同的选项顺序。终端命令和 Agent 指令均可选择优先使用当前窗格或每次新建标签页。Agent 指令另外显示专用标签页与 Codex 新对话选项，并显示当前指令的可用状态。Codex `/goal` 使用新标签页或复用专用标签页。

## 桌面基准

以下数据是内嵌终端技术方案时期的测量记录。比较新改动时，在同一设备和显示设置重新执行基准。

参照 [Herdr benchmark](https://github.com/herdrdev/herdr-app/blob/4c14b47be28c917022991184ea4cfdb70646aaa7/scripts/bench.py)，使用原生 WebView、真实 PTY、生产输入队列、输出背压和渲染切换。基准独立启动测试进程和窗口。每轮执行前台回显、四个后台窗格持续输出及四个可见窗格持续输出，并校验输出序号和最后的完成标记。

```bash
# 第一个终端，保持运行
npm run dev -- --host 127.0.0.1 --port 4183 --strictPort

# 第二个终端，分别运行分片和同批合并模式
cargo run --locked --manifest-path src-tauri/Cargo.toml --example terminal_benchmark -- 4183
cargo run --locked --manifest-path src-tauri/Cargo.toml --example terminal_benchmark -- 4183 --baseline
# 保留解析分片，仅切回逐字节回调解码，隔离测量解码成本
cargo run --locked --manifest-path src-tauri/Cargo.toml --example terminal_benchmark -- 4183 --legacy-decode
```

每轮输出一行 JSON。将窗口留在前台并保持屏幕解锁，在同一设备和显示设置交替运行两种模式。记录回显到 xterm 解析完成的 p95、WebView 帧回调间隔 p95、PTY 输出吞吐、Base64 解码总时间和宿主进程 CPU。宿主 CPU 与 WebView 子进程分开统计。窗口不可见或没有帧回调时，帧指标为 `null`。帧回调反映 WebView 的调度；实际屏幕呈现和物理键盘回显还需原生观测。Windows 应在交互式桌面会话运行；Linux 的 Xvfb 结果单独记为虚拟显示。

Linux WebKitGTK 在 Xvfb 下交替测了两轮，解析分片在两组都启用。下表取各组两轮指标的中位数。

| 场景         | 解码耗时（ms/MiB） | 回显到解析 p95（ms） | 帧回调间隔 p95（ms） | 吞吐（MiB/s） |
| ------------ | ------------------ | -------------------- | -------------------- | ------------- |
| 四个后台窗格 | 14.85 → 2.86       | 40.5 → 31.5          | 44 → 33              | 19.52 → 26.82 |
| 四个可见窗格 | 16.46 → 3.06       | 25.5 → 20            | 36 → 26              | 22.91 → 32.70 |

据此用直接填充 `Uint8Array` 替代每字节回调，保留原始 ANSI 与 UTF-8 字节。吞吐随解码改进上升，测试宿主 CPU 也随处理字节量上升。macOS 锁屏环境已验证真实 PTY 路径和输出序号，只记录回显到解析延迟与吞吐。

Windows 原生基准已编译。在 SSH 的 Session 0 中，WebView2 窗口未能启动，前台数据需在交互式桌面采集。基准为窗口初始化设置单独超时。
