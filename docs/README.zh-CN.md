# 文档中文导读

这里汇总各篇英文详细文档的中文要点；完整步骤、字段表和示例以对应的英文原文为准。
应用内的界面文字（设置、导入对话框、提示等）均同时提供 **English** 与 **简体中文**，可在顶部 `中文 | EN` 切换。

## [making-a-tsumego-collection.md](making-a-tsumego-collection.md) — 从 SGF 到自己的题集

- **最简单**：应用内 **题库 → 导入题集**，选一个 SGF 文件夹；预览通过数/跳过原因，选 **严格** 或
  **答案主线** 方式，填题集名与 ID，然后导入（详情见 [README.zh-CN.md](../README.zh-CN.md) 的导入章节）。
  导入题集存在当前浏览器的 IndexedDB，出现在题库里，可练、可移除；不需要 Node 或服务器。
- **命令行**：`tools/import.mjs --source "<文件夹>" --set-id my-set --set-title "标题" [--profile strict|answer-line] [--dry-run] [--add]`。
  一位作者的一个分册 = 一个题集；文件名决定题目顺序（用零填充的编号）；**同一题集重新导入时不要改顺序**，否则进度 ID 会变。
- **严格模式要求**：`AB`/`AW` 双方摆子、主线含成功评论（`恭喜`、`答对`、`佩服`、`Correct`、`Also correct` …）、
  所有分支合法。黑先/白先、单线/分支都可以；旧版编辑器/自定义规则可能更严格（编辑器仍只做 19×19 黑先、分支题）。
- **答案主线模式**：只保留第一主线，并在终点补 `Correct`；已有成功标记保留；中性的终点评论（如 `万年劫`）保留为
  `Correct\n万年劫`；失败评论被替换。被丢弃的额外变化以 `Unknown` 占位保存（见下）。
- **标签**：便携格式支持 `taxonomy.json` 与每题的 `tags` / `primaryTag` / `difficulty`；**源文件夹名就是编辑标签**：
  一个子文件夹 → 一个 theme 标签（如 `seg950-ch01`、`kiso1000-theme-01`、`1000-…`），中文标签保留原文（去掉开头编号），
  英文标签是编辑翻译（手写时）或原文件夹文字（应用内自动导入时）。还可加 `side-*`、`goal-*`、`level-*`。
  **目前应用内没有标签编辑器或筛选界面**，但 manifest / 便携 bundle 已经保存。
- **授权**：只使用自有、公有领域或有明确再分发许可的题目；Go Game Guru 是 CC BY-NC-SA 4.0（非商业、署名、相同方式共享）。
  混用题集时留意授权兼容；应用内页脚/关于只显示 `DATA.meta.credit`，`--add` 不会自动加入新题集的署名。
  **绝不把 `problems/` 提交进公开仓库。**

## [adding-puzzle-collections.md](adding-puzzle-collections.md) — `tools/import.mjs` 与多题集

- 同一份共享核心 `src/collection-core.js` 同时服务命令行与应用内导入：自动检测 UTF-8 / GB18030 / Big5（`CA[big5]`）。
- 命令行选项：`--source`（递归）、`--limit`（最多接受数）、`--profile strict|answer-line`、`--set-id`、`--set-title`、
  `--dry-run`、`--add`（只替换同 ID 的题集，保留其他题集与 `meta`）。
- 跳过原因：`noSuccess`（无成功评论）、`noSetup`（缺某色摆子）、`illegal`（非法着法）、`parse`/`convert` 等；
  `--dry-run` 只打印计数与原因，不写文件。
- 输出：`problems/<set-id>/NNN.sgf`、`manifest.json`、`problems-data.js`；ID 为 `<set-id>-001…` 按扫描顺序。
  `--add` 保留原 `meta`、追加 `meta.collections` 条目；新题集的授权/署名不会自动显示，要手动更新。
- 默认 `strict` 只把 SGF 当作已有答案树；`answer-line` 用于只有答案线的死活书（黑先/白先皆可）。
- 其它 SGF 约定（不同成功/失败用语、白先历史数据等）可调整 `classifyComment()` 与共享核心，并在 `tests/` 加测试。

## [portable-bundles.md](portable-bundles.md) — 可移植题集与进度

- **题集 bundle** `tsumego.collection`（文件夹）：`collection.json`（题目列表、id、sha256、tags、difficulty、授权/署名）、
  `taxonomy.json`（标签词表）、`problems/*.sgf`、`license/`、`ATTRIBUTION.md`、`checksums.sha256`。
  不含任何玩家历史。
- **进度文件** `tsumego.progress`（JSON）：profiles、attempts、summary、daily、SRS 安排；可选、独立于题集。
- 导出/安装：`node tools/export-collection.mjs --out exports/my-set`、`node tools/import-collection.mjs --bundle exports/my-set --replace`
  （`--dry-run` 先验证；替换整个本地 `problems/`）。进度：`export-progress` / `import-progress`（合并为新的本机用户，通过设置导入备份）。
- 当前应用内“导入题集”存到浏览器 **IndexedDB**，并不直接对应可移植 bundle；导出/跨设备题集仍用以上 Node 工具。
- 兼容性：`import-collection` 现在接受**双方摆子 + 主线成功标记 + 合法着法**的题，黑/白先、单线/分支皆可（与 `answer-line` 生成的结果兼容）。
- 校验与安全：导入前检查格式/版本、所有校验和、每题 sha256、taxonomy 引用与每题合法性；全部通过才写；不包含进度或用户数据。

## [sgf-comment-markers.md](sgf-comment-markers.md) — 成功/失败评论用语

- 判题读的是 SGF 评论，无需私有属性。**成功**：含 `恭喜` / `答对` / `佩服` 且不含失败词；或以 `Correct` / `Also correct` 开头。
- **失败**：`失败`、`没成功`、`不成功`、`未成功`、`重来`、`再做`、`再想`、`换种`、`换一种`、`不对`、`不行`、`错了`、`被吃`、`自杀`、
  `Almost correct`、`Wrong`、`Incorrect`、`Not correct`、`Try again` 等（完整见 `src/puzzle-model.js` 的 `classifyComment()`）。
- 正确子分支 = 子树中包含成功叶；错误分支可带失败评论和驳着。行文时不要在同一评论混用成功/失败词。
- 答案主线导入器只认这些标记，不认识其它语言或自定义用语；遇到新约定要扩展 `classifyComment()` 并加测试。

## [sgf-ff4-assessment.md](sgf-ff4-assessment.md) — 现有数据的 FF[4] 检查（英文）

- 对当前 420 道 Go Game Guru 题（以及旧的 `tom-chuji` 快照）做过 `sgfmill` 解析检查：语法、根属性、坐标、摆子、标记等；
  结论是通过，无 FF[4] 违规（FF[4]、GM[1]、SZ[19]、CA[UTF-8] 等齐全）。
- 这是对**本地数据**的审计；公开仓库不包含题谱，所以该文件不是公开数据的一部分；新题库导入后建议重新跑解析/合法性测试。

## 互动驳着、棋盘报告、可选 KataGo 与虚拟题集（v0.3.13；详见 [README.zh-CN.md](../README.zh-CN.md)）

- **互动驳着**：走入记录的错误分支后，玩家继续走自己一方，对手按记录自动应手，走到变化末尾才计错并显示 ✗ 与“再试一次”；驳着中隐藏提示/看答案并禁用撤销。
- **棋盘报告**：侧栏正常文档流中的卡片（可在**设置 → 棋盘报告卡片**开关）显示裁剪大小、攻击/防守方推断及依据、实时黑白子数、题目标签、只由初始摆子生成的裁剪 SGF（含带符号 KM、`RU[Chinese]`；显示实际发给引擎的 SGF，含仅引擎可见的隐藏加固子）和最新 GTP 控制台文字；不随落子更新 SGF。
- **裁剪边界吃子**：引擎对局按裁剪棋盘（KataGo 所见）为边界计算落子与提子，撤销/重建同样使用裁剪边界。
- **可选 KataGo**：**设置 → KataGo 引擎**（默认关闭；开启时检查文件/桥接，**测试引擎** 实际询问 GTP 名称/版本）；顶栏 🤖/⏳/⚠️ 徽标反映可用性；仅本地 `npm start`/启动器提供桥接，走出 SGF 变化树的合法着法由 KataGo 续弈（裁剪棋盘、GTP）；支持停一手/认输、`final_score`、死子移除与结果卡（KataGo 胜时只显示黑胜/白胜）；引擎对局不计入 SRS/解题卡；静态托管没有引擎端点。当玩家为攻击方、KataGo 为防守方时，仅在引擎 SGF 中沿真实棋盘边缘为攻击方增加隔点加固棋子（不显示在棋盘/报告 SGF）。
- **虚拟题集**：**题库 → ＋ 虚拟题集**，跨题集按标签（Any / All）筛选，实时匹配数，可训练、编辑、删除；存在 `settings.virtualCollections`，成员动态计算。
- **启动选择玩家**：登记了多位本机玩家时，启动先要求选择玩家，再开始该玩家的队列。

## 其它

- 导入题集的 `Unknown` 占位：额外变化存于 `problem.unresolvedVariations`（`outcome:'unknown'` + 着法序列 + 可选注释），
  题目加 `variation-outcome-unknown`；题面完全缺失才用 `Unknown` + `goal-unknown`。它们目前只是给未来变化编辑器的占位，**不参与判题**。
- 测试：`npm test`（122 项 Node 测试）与 `npm run e2e`（308 项真实 Chrome/Edge 检查；需要本地 420 题数据）。
- 完整功能、截图、测试覆盖与发布步骤见 [README.md](../README.md)（英文）和 [README.zh-CN.md](../README.zh-CN.md)（中文）。
