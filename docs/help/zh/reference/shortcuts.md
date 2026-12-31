---
id: shortcuts
title: 键盘快捷键
description: 使用命令面板、设置与刷新快捷键。
since: "0.1.4"
tags: ["键盘", "快捷键", "命令面板"]
related: []
---

# 键盘快捷键

| 操作     | macOS | Windows / Linux |
| -------- | ----- | --------------- |
| 命令面板 | ⌘ K   | Ctrl K          |
| 设置     | ⌘ ,   | Ctrl ,          |
| 刷新数据 | ⌘ R   | Ctrl R          |

## 命令面板

快速跳转到技能、技能组和项目，或执行可用操作。输入框正在编辑时，部分全局快捷键不会触发。

## 帮助中心

使用 Tab 移动焦点，Enter 打开文章。文章目录链接定位到相应章节，浏览器或应用返回操作保留路由历史。

## 快速截图

在 AgentHub 菜单栏或系统托盘点击「快速截图」，也可以在命令面板搜索「快速截图」。标准版和定制版的默认截图快捷键在 macOS 上为 Command + Shift + A，在 Windows 和 Linux 上为 Alt + A。多个版本使用同一快捷键时，只有先注册成功的版本响应。它退出或释放快捷键后，等待中的版本会自动接管。各版本分别保存快捷键和截图完成动作。打开「设置 → 快捷指令」，点击当前组合键即可重新录入。按 Esc 取消，点击「清除」停用热键，菜单入口仍然可用。配置仅保存在当前电脑。

截图会冻结鼠标所在显示器的画面。macOS 上可框选顶部菜单栏和程序坞。拖动框选，用选区边缘调整大小。工具栏可以添加箭头、图形、文字、画笔、高亮或马赛克。按 Enter 或双击选区完成，按 Esc 放弃。完成时默认复制到剪贴板。点击保存按钮可将截图保存到当前电脑图片目录的 AgentHub 子目录。关闭「完成截图时复制到剪贴板」后，确认截图时会改为保存文件。点击 Agent 会复制截图，并尝试粘贴到截图前活动的本地 Agent 窗格，不会自动发送。原窗格不可用时，可以手动粘贴。钉图后按 Esc 或双击关闭，再开始下一次截图。

拖动蓝色边框移动选区，拖动八个控制点缩放。使用绘图工具时可按住空格拖动选区。选择移动工具后，拖动标注可调整位置。选中图形后可调整大小、粗细和颜色。方向键微调，按住 Shift 每次移动 10 像素。按 Delete 或退格删除选中的标注。

选择文字工具后，点击选区输入文字。按 Enter 确认，Shift + Enter 换行，Esc 取消编辑。双击已有文字可以重新编辑。

通过 UU 远程操作时，请在被控电脑安装并启动 AgentHub。控制端识别到 UU 远程前台应用时，在 macOS 和 Windows 上暂时释放本机热键。如果 UU 没有转发组合键，请点击被控电脑的菜单入口。需要让图片只留在被控电脑时，请关闭自动复制，并检查图片目录是否启用了云同步。

macOS 交互截图无法录屏时，AgentHub 会在当前页面弹出「权限引导」。点击「打开系统设置」可授权屏幕录制，返回弹窗后会自动重新检测。若开关已开，请完全退出并重新打开当前应用，再重新截图。Linux 的全局热键依赖 X11，Wayland 仅支持单屏，需安装 grim 且合成器支持它，无法注册热键时可尝试菜单入口。

### 在命令行操作

保持同一台电脑的 AgentHub 桌面端运行。用 `agent-hub-cli screenshot` 打开截图编辑器，或直接保存所需画面。

```sh
agent-hub-cli screenshot capture --json
agent-hub-cli screenshot capture --region 100,120,640,360 --output ./selection.png
agent-hub-cli screenshot shortcut show
agent-hub-cli screenshot shortcut set Ctrl+Shift+G
agent-hub-cli screenshot shortcut set --on-confirm save
agent-hub-cli screenshot shortcut clear
agent-hub-cli screenshot shortcut reset
```

区域的四个数分别为原图像素的左上角 X、Y、宽和高。指定的 PNG 文件不能已存在。仅复制时使用 `--copy`，不能同时指定输出文件。远控时应在被控端运行命令。
