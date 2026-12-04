完成之后移动到 Verifying，然后写上日期，附上报告的超链接。

# Todos

- [ ] 继续检查其他应用了新设计的页面，调整背景和卡片的对比度。
- [ ] Judger 题目计时新增 编辑器 tab 关闭之后 暂停计时。
- [ ] 删除 Terminal 与主 Editor 之间的空隙，使其衔接方式与 Sidebar 和主 Editor 一致。

- [ ] **P1 · Markdown 关闭前可能丢失最后一段输入。** Vditor 的 `input` 回调默认延迟 800 毫秒，原生输入监听只设置 `dirty`，此时关闭标签页可能未同步宿主，也没有未保存提示。及时同步输入，让关闭和保存流程等待同步完成。（人类意见：关闭之前线保存一次）位置：`extensions/shortestpath.judger/static/markdown-editor.js:53–58`。
- [ ] **P2 · 重命名源码后速记和画图失去关联。** 存储名由源码路径计算，现有 `sourceLifecycle` 只迁移 `.prob` 和 `.prob.judger`，遗漏新增的 `.notes.md` 与 `.drawing`；重命名源码或父目录后打开速记会显示空内容，旧数据仍留在原存储位置。将这些文件纳入源码迁移，并更新已打开面板的存储绑定。位置：`extensions/shortestpath.judger/src/problemNotes.ts:46–48`。
- [ ] **P2 · 官方样例仍可点击“设为期望输出”。** `readonlyData` 只保护输入框，该操作仍调用没有样例保护的 `updateCase`，使界面显示用户程序输出作为官方答案，而宿主保存时恢复官方内容。隐藏该操作，并在 `updateCase` 中拒绝修改官方样例。位置：`extensions/shortestpath.judger/src/webview/frontend/CaseView.tsx:291–300`。
- [ ] **P2 · 关闭内嵌 Judger 后控制器始终被保留。** `dispose` 只移除消息监听，没有从 `embeddedViews` 移除控制器或清理 `currentProblem`、`recentProblems`；长时间刷题会持续保留测试数据，已关闭控制器仍参与消息路由遍历。在最后一个宿主关闭、相关运行结束后回收控制器。位置：`extensions/shortestpath.judger/src/webview/JudgeView.ts:125–132`。
- [ ] **P3 · JSX 中的 lint 标记会显示在界面上。** JSX 子节点中的 `// allow-any-unicode-next-line` 会成为可见文字，影响 `ONLINE_JUDGE` 按钮和差异预览。改为 JSX 注释或移到 JSX 表达式外。位置：`extensions/shortestpath.judger/src/webview/frontend/components/TaskStatusBar.tsx:55–56`、`extensions/shortestpath.judger/src/webview/frontend/CaseView.tsx:316`。

## Verifying

- [ ] 2026-12-02 · Markdown 默认使用 Vditor，支持公式和编辑模式切换。[交付报告](reports/markdown-vditor-2026-12-02.md)
- [ ] 2026-12-02 · 降低新标签页和浏览器新标签页卡片与背景的对比度。[交付报告](reports/todos-2026-12-02.md)
- [ ] 2026-12-02 · 调查应用体积，清理构建残留的重复 Vditor 资源。[体积报告](reports/app-size-2026-12-02.md) · [构建报告](reports/judger-results-2026-12-02.md)
- [ ] 2026-12-02 · 突出样例面板的“运行全部”，输出比较使用 VS Code 内置差异编辑器。[交付报告](reports/judger-results-2026-12-02.md)
- [ ] 2026-12-01 · Judger 自动识别 `freopen` 并在测试时保留标准输入输出。[交付报告](reports/judger-freopen-2026-12-01.md) review：没有任何提示提示用户我识别了 freopen
- [ ] 2026-12-01 · 新增按题保存的 Markdown 速记，以及 Judger 空测试点草稿。[速记报告](reports/problem-notes-2026-12-01.md) · [Judger 报告](reports/judger-empty-draft-2026-12-01.md)  review: 速记的画图：你有没有发现本来就有一个 shortestpath.draw 插件？还有：小窗添加支持全屏


# Solved

- [x] 2026-11-13 · 审查 IDE 自有代码，整理问题汇报表和代码清洗顺序。[审查报告](reports/ide-code-audit-2026-11-13.md)
- [x] 2026-11-13 · clangd 默认添加 `--header-insertion=never`。[交付报告](reports/clangd-header-insertion-2026-11-13.md)
- [x] 2026-11-12 · 重构 IDE 和 VS Code 工作台界面，统一设计语言、圆角与文案。[交付与审查报告](docs/ui-redesign-2026-11-12.md)
