# 当前电脑截图

仅在用户明确要求截图或配置截图键时使用。需要同一电脑上的 AgentHub 桌面端运行，并拥有系统屏幕捕获权限。不要使用 `--skills-root`。处理网页预览标签时使用 `preview screenshot`。

```sh
"$SM" screenshot --help
"$SM" screenshot shortcut show --json
"$SM" screenshot open
```

`screenshot` 等同于 `screenshot open`。返回 `requested` 表示已请求打开编辑器，用户仍需框选和确认。不要将它视为已保存的图片。需要交互标注、钉图或复制到剪贴板并粘贴到活动 Agent 窗格时用此入口。

## 保存或复制

```sh
"$SM" screenshot capture --json
"$SM" screenshot capture --region 100,120,640,360 --output ./selection.png --json
"$SM" screenshot capture --region 100,120,640,360 --copy
```

默认截取鼠标所在显示器。区域参数为相对该显示器左上角的 X、Y、宽、高，按原图像素计算。宽高必须为正，不能超出显示器。默认保存到本机图片目录的 AgentHub 子目录，以返回的 `saved`、`width` 和 `height` 为准。指定路径必须以 .png 结尾，父目录须存在，不能覆盖已有文件。只在用户要求时使用 `--copy`，它和 `--output` 互斥。剪贴板可能被远程软件同步。

## 管理快捷键

```sh
"$SM" screenshot shortcut set Ctrl+Shift+G
"$SM" screenshot shortcut set --on-confirm save
"$SM" screenshot shortcut clear
"$SM" screenshot shortcut reset
"$SM" screenshot shortcut show --json
```

`set` 支持 Control、Alt、Shift、Command 等修饰键加字母、数字或功能键。标准版在 macOS 上默认 Command + Shift + A，保留 Option + A 输入 å。Windows 和 Linux 默认 Alt + A。定制版默认不绑定全局截图快捷键，执行 `reset` 会清除绑定。完成动作可选 save 或 copy，仅影响交互截图。`clear` 仅关闭全局键，`reset` 仅恢复默认键。修改后读回 settings、available 和 suspended。若报告冲突，读回当前设置并选择其他组合。超时先检查实际状态，不自动重试。

使用 UU 远程时，在需要截图的被控电脑上运行 CLI。控制端的 CLI 始终操作控制端自身。截图不会通过此命令自动传回。Linux 全局热键依赖 X11，Wayland 截图仅支持单屏，需要合成器支持 grim 并已安装该工具。
