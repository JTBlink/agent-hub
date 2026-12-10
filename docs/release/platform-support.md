# 平台支持矩阵

| 平台    | Runner           | 架构                               | 安装包              | 说明                                                                                     |
| ------- | ---------------- | ---------------------------------- | ------------------- | ---------------------------------------------------------------------------------------- |
| Windows | `windows-latest` | x86_64                             | NSIS `.exe`         | 启用 `ENABLE_WINDOWS_SIGNING` 且三项 Secrets 完整时使用 Authenticode，否则生成未签名包。 |
| macOS   | `macos-15-intel` | Universal（Apple Silicon + Intel） | `.dmg`              | 启用 `ENABLE_APPLE_SIGNING` 且六项 Secrets 完整时签名，否则生成未签名包。                |
| Linux   | `ubuntu-24.04`   | x86_64                             | `.AppImage`、`.deb` | AppImage 为便携包，`.deb` 面向 Debian/Ubuntu 系列。                                      |

平台表为当前构建目标，实际发布前需在对应原生 Runner 完成安装与 smoke 验证。未配置签名的包可能出现系统安全提示。

macOS 在 Intel Runner 上启动验收，并从 DMG 检查可执行文件同时包含 Apple Silicon 和 Intel 架构。该构建任务预留 105 分钟，覆盖冷缓存时的双架构编译和安装测试。

## 本地数据

默认数据集中在 `~/.agent-hub`，Windows 对应 `%USERPROFILE%\.agent-hub`。数据库为 `agent-hub.db`，日志在 `logs/`，配套 CLI 在 `bin/`。

旧版 `~/.agenthub` 和原管理器 `~/.skills-manager` 不自动迁入。卸载应用不主动删除本地数据。

## 当前限制

应用内自动更新暂未启用，设置页提供本项目发布页。Git 备份需要用户配置远端和认证，覆盖技能、任务定义及受支持的用户配置；凭据、数据库、任务运行状态和日志留在本机。
