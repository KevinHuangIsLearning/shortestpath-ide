完成之后移动到 Solved / Verifying / Optimizing，然后写上日期，附上报告（如有）的超链接。

不需要打勾，人工确认后会打勾。

只完成部分功能不算完成。

# Todos

- [ ] 首页接入 CLIST.by，推送比赛信息（先不做）
- [ ] 删除模态编辑器里多余的 `closeOnlyContainer` 关闭按钮容器，统一用普通标题栏（SPOJ 题解面板随之改用普通头部，去掉 `modalCloseOnly` / `modalHideHeader`）。
- [ ] 默认不补全函数参数，如 <https://github.com/KevinHuangIsLearning/shortestpath-ide/issues/97> ，但是允许在设置中打开。

# Solved / Verifying / Optimizing

- [ ] 2026-12-29 · SPOJ 题面换行时图片位置计算错误：带 KaTeX 公式的段落在画布排版中换行偏宽，溢出到后面的图片上；已把 KaTeX 子树的实测盒模型样式一并写入画布副本。
- [ ] 2026-12-28 · 删除已停用的旧版开箱向导（独立窗口那套 `first-run` 遗留代码和资源），现行「初始配置」标签页不受影响。
