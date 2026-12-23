# 产品截图维护规则

产品截图和页面清单见 [产品截图目录](../../../docs/images/README.md)。

## 更新截图

1. 启动或复用本机 Vite 前端预览服务器。默认地址为 `http://localhost:1420`。
2. 执行 `node scripts/website/capture-product-screenshots.mjs`；只更新一张时可附加文件名，例如 `node scripts/website/capture-product-screenshots.mjs project-workspace.png`。
3. 检查每张图片：没有空白、加载或报错页面，选中状态符合表中用途，文字可读且没有本机信息。项目页打开示例 README，Git 页打开提交图，技能页选择全部技能。
4. 执行 `npm run website:build` 和 `npx vitest run scripts/website/tests/build-homepage.test.mjs`，验证站点资源和版本注入。
5. 预览桌面及移动端布局，点击官网各个截图标签，检查替代文本、标题和实际图片一致。发布后再核对线上资源，未发布时不要宣称官网已上线。

脚本只允许本地预览来源，使用隔离的临时 Chromium profile，以无界面模式捕获 PNG，结束后清理该 profile。它不读取日常浏览器数据。可用 `AGENT_HUB_SCREENSHOT_BROWSER` 指定浏览器可执行文件，用 `AGENT_HUB_PREVIEW_ORIGIN` 指定本地端口。

手动查看：`/tests/browser/product-preview.html?view=worktree&theme=dark&language=zh&capture`。`view` 还支持 `git`、`tasks`、`skills`、`dashboard`、`fleet`、`automation`。自动化的指定编辑、模板及执行状态见拍摄脚本的 `shots` 列表。

项目 README 直接使用 `docs/images/` 的图片；官网构建将主要页面图复制到 `assets/`，两处共用同一图片源。修改源码中的图片集合后，同步更新构建脚本与资源校验，避免手工维护官网截图副本。
