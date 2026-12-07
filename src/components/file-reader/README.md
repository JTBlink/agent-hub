# 文件阅读器

`FileReader` 是可嵌入的文本文件阅读区，`FileReaderDialog` 提供应用内模态阅读窗口。模块不依赖自动化、技能、Tauri 或文件系统。两种入口共用目录树、标签页、Markdown 预览和源码编辑。

```tsx
import { FileReaderDialog, type ReaderFile } from "./file-reader";

const files: ReaderFile[] = [{ path: "docs/README.md", content: "# Example" }];

<FileReaderDialog
  files={files}
  initialPath="docs/README.md"
  onClose={closeReader}
/>;
```

- `files`：受控的 UTF-8 文本内容，`path` 是当前阅读器内唯一的文件标识，使用 `/` 分隔目录。
- `initialPath`：挂载时选择的文件，默认选择首个文件。更换整个文件集合时，调用方可用 React `key` 开启新的阅读会话。
- `directoryActions`：可选，显示在左侧目录栏顶部、弹窗标题下方的目录操作；提供时替代文件工具栏中的 VS Code 入口，切换或关闭文件不影响目录操作。自动化源码使用共享目录按钮打开任务根目录。
- `onContentChange(path, content)`：可选；省略时只读，传入时由调用方立即更新 `files`。模块不另存一份草稿，不自行落盘或决定保存时机。
- `maxLength`：可选，由接入方按存储限制提供。
- `onOpenInVscode(path)`：可选异步回调，打开当前文件的本地版本；接入方解析真实路径并启动 VS Code。未提供时工具栏入口禁用，提示文件尚无本地路径。阅读器提供等待、失败与重试反馈，不自动保存草稿；切换文件后旧请求不会覆盖新文件状态。
- `openInVscodeHint`：可选，覆盖外部编辑器提示并在状态栏显示。发现页通过接入方生成当前预览的临时副本，VS Code 中的修改不写回任务；副本在应用退出时清理，已保存任务继续打开原文件。
- 弹窗额外支持 `title`、`description` 和 `onClose`；挂载即打开，关闭后由调用方卸载。`description` 可说明业务保存方式。

接入方负责读取、加载、错误反馈及保存。原生 `dialog` 管理焦点、背景不可操作和 Escape 取消；若父弹窗监听全局键盘事件，应跳过目标位于 `dialog[open]` 内的事件。点击背景不关闭，避免意外中断阅读。

需要按需读取文件时，可用 `FileReaderLayout` 复用目录树和标签。文件条目只需提供 `path`，`renderFile` 接收选中条目并负责读取和呈现。文本视图可复用 `FileContent`，通过 `renderMarkdown` 提供宿主的 Markdown 展示。

源码阅读与编辑共用 CodeMirror 6，语言按文件扩展名从本地打包资源加载，支持 Python、Shell、PowerShell、JSON、YAML、TOML、JS/TS、Rust、C/C++、C#、Java、Go、SQL、HTML/XML、CSS、Diff/Patch、Dockerfile、CMake 和 Markdown；未知类型显示纯文本。行号、换行、选择复制和撤销由编辑器统一处理，配色引用应用明暗主题 token。宿主仍持有草稿并决定保存时机和长度限制。

Markdown 预览复用通用 `MarkdownContent`，代码块与编辑器共用语言解析器和高亮主题。此文本接口不加载图片，也不解析附件或相对链接；不提供二进制文件查看或操作系统级独立窗口。

源码编辑器支持 `Cmd/Ctrl+F` 搜索当前文件及工具栏搜索入口，支持大小写、全字、正则、匹配高亮与计数；`Enter` / `Shift+Enter` 或上下按钮跳转，`Escape` 关闭并返回编辑器。只读模式同样可用，搜索当前内存内容，不读取其他文件。超过 10,000 处匹配时计数显示上限，仍可继续导航。快捷键由焦点所属编辑器处理，不注册全局快捷键。

直接嵌入 `FileContent` 的宿主可通过 `actions` 扩展同一工具栏，或通过 `toolbarContainer` 把控件放入宿主工具栏；路径面包屑始终保留在编辑器上方。宿主可提供 `localPath` 作为完整路径提示与复制内容，阅读器不自行解析本地路径。Worktree 文件面板在此接入编辑、保存、取消与刷新，并通过 `useWorktreeDocument` 统一保留会话内草稿、处理磁盘内容冲突；Git 页面复用该面板，MR/PR 文件差异复用 `FileReaderDialog`。模块自身不决定保存位置。
