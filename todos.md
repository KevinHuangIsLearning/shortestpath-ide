完成之后移动到 Verifying / Optimizing，然后写上日期，附上报告的超链接。

只完成部分功能不算完成。

# Todos

- [ ] Judger 的题目超链接到了外部浏览器打开了，应该到内置浏览器打开。

- [ ] 速记浮窗独立于源码标签，切换标签时只切换内容。当前切换时会重建浮窗。[复查记录](reports/problem-notes-2026-12-19.md)
- [ ] 首页接入 CLIST.by，推送比赛信息（先不做）

# Verifying / Optimizing

- [ ] 2026-12-19 · 速记浮窗和草稿合并。草稿支持新建独立速记，关联速记按工作区目录和原文件名展示，点击后打开草稿标签页。[交付报告](reports/problem-notes-2026-12-19.md)
- [ ] 2026-12-19 · 速记 Markdown 可粘贴从编辑器复制的代码，并支持 ⌘X 剪切。[交付报告](reports/problem-notes-2026-12-19.md)
- [ ] 2026-12-19 · 速记最大化时隐藏右侧题目网页，还原后恢复显示。[交付报告](reports/problem-notes-2026-12-19.md)
- [ ] 优化 Judger 的 UI，使无关内容减少，UI美化。

# Solved

- [x] 2026-12-12 · 题目速记小窗内可打开网页，并可设置默认网址（例如 `docs.new`）。[交付报告](reports/problem-notes-2026-12-12.md)
- [x] 2026-12-12 · 题目速记小窗可拖动位置并调整大小。[交付报告](reports/problem-notes-2026-12-12.md)
- [x] 2026-12-11 · 为什么 SPOJ 的自定义样例测试，没法粘贴，没法右键，没法 cmd + a？没法选中复制。[交付报告](reports/oj-embedded-samples-clipboard-2026-12-11.md)

- [X]  2026-11-13 · 审查 IDE 自有代码，整理问题汇报表和代码清洗顺序。[审查报告](reports/ide-code-audit-2026-11-13.md)
- [X]  2026-11-13 · clangd 默认添加 `--header-insertion=never`。[交付报告](reports/clangd-header-insertion-2026-11-13.md)
- [X]  2026-11-12 · 重构 IDE 和 VS Code 工作台界面，统一设计语言、圆角与文案。[交付与审查报告](docs/ui-redesign-2026-11-12.md)
- [X]  2026-12-04 · 检查应用新设计的其他页面，降低新版本提示对话框卡片与背景的对比度。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-04 · 关闭 Judger 题目源码标签后暂停计时，重新打开时恢复。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-04 · 移除 Terminal 与主 Editor 之间的多余空隙，使其衔接方式与 Sidebar 和主 Editor 一致。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-04 · Markdown 关闭前同步并保存最后一次输入，保存失败时保留标签页。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-04 · 重命名源码或父目录时迁移速记和画图，并保留打开面板的存储绑定。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-04 · 隐藏官方样例的“设为期望输出”操作并拒绝通过 `updateCase` 修改官方样例。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-04 · 最后一个内嵌 Judger 宿主关闭且运行任务结束后回收控制器和题目状态。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-04 · 修复 TaskStatusBar 和差异预览中的 JSX lint 标记可见问题。[交付报告](reports/todos-2026-12-04.md)
- [X]  2026-12-02 · Markdown 默认使用 Vditor，支持公式和编辑模式切换。[交付报告](reports/markdown-vditor-2026-12-02.md)
- [X]  2026-12-02 · 降低新标签页和浏览器新标签页卡片与背景的对比度。[交付报告](reports/todos-2026-12-02.md)
- [X]  2026-12-02 · 调查应用体积，清理构建残留的重复 Vditor 资源。[体积报告](reports/app-size-2026-12-02.md) · [构建报告](reports/judger-results-2026-12-02.md)
- [X]  2026-12-02 · 突出样例面板的“运行全部”，输出比较使用 VS Code 内置差异编辑器。[交付报告](reports/judger-results-2026-12-02.md)
- [X]  2026-12-01 · Judger 自动识别 `freopen` 并在测试时保留标准输入输出。[交付报告](reports/judger-freopen-2026-12-01.md) review：没有任何提示提示用户我识别了 freopen
- [X]  2026-12-01 · 新增按题保存的 Markdown 速记，以及 Judger 空测试点草稿。[速记报告](reports/problem-notes-2026-12-01.md) · [Judger 报告](reports/judger-empty-draft-2026-12-01.md)  review: 速记的画图：你有没有发现本来就有一个 shortestpath.draw 插件？还有：小窗添加支持全屏
