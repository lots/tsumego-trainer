# Tsumego Trainer · 死活题训练器（中文说明）

本地优先的浏览器端**围棋死活题训练器**：按 SGF 答案树判题、互动驳着变化、可选 KataGo 续弈、提示、间隔重复（SRS）、
多本地用户与个人成绩；内置导入器、题目编辑器、双语界面和主题。纯静态站点，不需要服务器、账号或网络；可选的 KataGo 续弈只在本地 `npm start` / 启动器下可用。

**公开仓库：** <https://github.com/lots/tsumego-trainer>　|　English: [README.md](README.md)

> 仓库不包含任何棋谱数据。本地的 420 道 Go Game Guru 题由脚本从
> [Go Game Guru Weekly Go Problems](https://github.com/gogameguru/go-problems) 生成（CC BY-NC-SA 4.0）。

## 快速开始

```powershell
npm install
node tools/import-ggg.mjs --source "<go-problems 仓库路径>"   # 生成 problems/（420 道，3 个分册）
npm run build                                                 # src/ → app.js
npm start                                                     # http://127.0.0.1:8080/
```

- Windows 可双击 **`Start Tsumego.bat`**：自动选端口、打开浏览器；关闭最后一个标签页后控制台约 1.5 秒自动退出。
- **U 盘运行**：把整个 `dist/`（`npm run site` 生成，约 1.8 MB）复制到 U 盘，直接双击 `dist/index.html`
  即可在 Chrome/Edge 中离线运行，无需 Node。进度保存在**使用它的那台电脑的浏览器**里；
  换电脑请 **设置 → 导出备份 / 导入备份**。详见英文 README 的 *Run from a USB stick*。
- 也可以直接双击工作区根目录的 `index.html`（`file://`；Chrome/Edge 测试通过）。

## 主要功能

| 功能 | 说明 |
|---|---|
| **判题** | 读取 SGF 答案树：正确着法接受；同一节点有多个正确分支时也接受（替代正解）。错误分支进入**互动驳着变化**：你走自己的一方，对方按记录自动应手；走到变化末尾才计错并显示 ✗ 和“再试一次”。驳着过程中隐藏提示/看答案，撤销不可用。 |
| **KataGo 引擎（可选）** | **设置 → KataGo 引擎**：开关、可执行文件、模型、GTP 配置和每手访问次数。开启后顶栏显示紧凑的 **🤖** 指示；只有走出 SGF 变化树之外的合法着法才交给 KataGo 代表另一方应手；记录的正解线与错误驳着线仍按 SGF 流程走。引擎对局中可**停一手**或**认输**：双方连续停一手后由 GTP `final_score` 判定玩家或 KataGo 胜（或和棋），并显示结果与比分（KataGo 胜时只显示“黑胜”或“白胜”）；停一手终局或任何一方认输后，都会读取 `whiteOwnership` 从棋盘移除死子。棋盘报告卡片里另有一个只读 **GTP 控制台**文本框，显示最近的 GTP 命令/响应与引擎错误。引擎认输算玩家胜，玩家认输算 KataGo 胜。终局后棋盘锁定，只保留“下一题”。仅本地 `npm start`/启动器可用；开启时先检查文件与本地服务，缺失/连不上会保持关闭并显示错误；设置里的 **测试引擎** 会实际启动并询问 GTP 名称/版本。引擎不可用或失败时回到普通训练流程，顶栏徽标分别显示 **🤖**（可用）/ **⏳**（检查中）/ **⚠️**（不可用）。 |
| **下一题 / Next problem** | 答题中操作区有“下一题”：本轮跳过本题、不记录评价；答对后的评价面板下方有通栏“下一题 →”：**未选择评价时按「会了 / Good」记录**，已看答案时也一样（可选择其他评价）。 |
| **提示 / 撤销 / 看答案** | 按 `H` 提示下一手（可再次切换显示/隐藏，不重复计数）；`U` 撤销用户上一步决定；`S` 看答案 — 从初始局面重放主线，并在最终棋盘上给存活的棋子标上序号；提子有 `+N` 徽标与合计。 |
| **间隔重复（SRS）** | 每次评价 Again / Hard / Good / Easy 都会安排下次复习；默认新题 10 题/天（可按用户设置 5–50 或全部）；每天的新题额度对**整个题库**生效，与所选训练分册无关。 |
| **下一题策略**（按用户） | **题库顺序**（默认）：在当前可出的题（到期复习/学习步 + 今日额度内的新题，排除已跳过的题）里按题号顺序选。**随机**：75% 从未答过的新题（池内均匀，额度未用完时）；25% 从复习池中抽（当前到期题 + 曾经错过的题；权重 `1 + mistakesTotal`，错得越多越容易被抽到）。某个池为空时回退到另一个池；本轮已评价的非到期错题不重复抽，因“重来/困难”而到期的学习步仍会回来。随机模式不严格执行“到期优先”，想严格按 SRS 请用题库顺序。 |
| **训练分册（Training collection）** | 题库页是分册列表；进入某个分册可看到该册全部题目的网格。**Train this set** 把出题队列、到期/新题计数和进度限定在该分册；**All collections** 恢复全库。**在题库里点任意一题，也会把它的分册设为当前训练分册**（即使此前是“全部”），因此评价后的下一题仍在该分册；此选择按用户保存，刷新后保留。删除正在训练的分册会回到“全部”。 |
| **多用户** | 顶部头像按钮打开用户管理：新增 / 切换 / 内联改名（非空、≤24 字符、不重名）/ 删除（有确认）。每位本地用户有独立的牌组、复习安排、每日额度、统计和偏好。开机时如果注册了多位玩家，会先弹出必须选择的**选择玩家**对话框；选择后切换到该玩家并开始其题目队列。 |
| **成绩** | 尝试数、一次答对率、平均用时、错误/提示次数、看答案次数、活跃天数、连续天数、自评分布、最近尝试记录。 |
| **排行榜** | 顶部 **排行榜** 按钮（用户 / 成绩弹窗中也有）打开本机所有用户的表格：名次、棋友（当前用户高亮）、已解决的不同题数 / 当前题库总数、一次答对率、当前连续天数、练习次数。按已解决数排序；并列依次比较一次答对率 → 连续天数 → 练习次数 → 用户创建顺序。统计**整个题库**，不受当前训练分册影响；只统计已评价、且仍在题库中的题目。 |
| **棋盘视图** | 局部（按棋子裁剪，手机更合适）或全盘 19×19；两个选项始终显示为 `[ 局部 | 全盘 ]` 分段开关，深色高亮的是当前选项。坐标用围棋字母（跳过 I）和从 19 开始的行号。 |
| **棋盘报告** | 题目显示时操作区下方的普通卡片（位于页面正常文档流中，随页面滚动，不固定悬浮）：**裁剪棋盘大小**（当前形态的裁剪列×行；全盘视图时仍显示裁剪大小）、启发式推断的**攻击方/防守方**及推断依据、当前显示棋盘的实时黑白子数、**标签**（导入题目用 taxonomy 标签并高亮主标签；没有标签的内置题回退为难度与先手方），以及一个只读 **SGF** 文本框（只由初始摆子生成，不随落子变化；`SZ` 为裁剪大小，`AB/AW` 为当前方向下的裁剪局部坐标；`KM` 为攻击方付给防守方的贴目 `RoundUp((裁剪面积 / 2) + 0.5)`，白防守时为正、黑防守时为负，角色不明时默认为正）。SGF 同时声明 `RU[Chinese Counting]`，KataGo 因此使用中国规则（数子 / area scoring）。角色推断优先题目文字 → 成功评论措辞 → 摆子数量；平局或含糊时显示**不清楚**。下方第二个只读 **GTP 控制台** 文本框显示最近一次引擎命令/响应与错误（`clear_board`、`loadsgf`、`play …`、`genmove …`、`final_score`、`kata-raw-nn …`）。可在**设置 → 棋盘报告卡片**中开关。卡片位于页面正常文档流中（随页面滚动）；完成页隐藏，弹窗会盖住。 |
| **4 角 8 形态** | 每次出题随机取棋盘的 8 个对称形态之一：原形 23%，其余 7 个各 11%。信息栏显示 `形态 X / 8`（或 `Form X / 8`）。 |
| **界面语言** | 英文 / 简体中文。顶部右侧 **`中文 | EN`** 分段开关（紧接着题库与设置），高亮即当前语言，点另一边立即切换整个界面并记住。**设置 → 语言** 仍提供 自动 / 中文 / English。棋子评论等 SGF 原文保持原语言。 |
| **主题** | **设置 → 主题**：**Light 浅色（默认）**、**Medium 中间色**、**Dark 深色**。设备级设置（`settings.theme`），立即应用到整个界面；木色棋盘、棋子、坐标保持不变。 |
| **页脚 / 版本** | 页脚显示当前用户（头像 + 名字）与 `Tsumego Trainer v0.3.13`；设置弹窗底部也显示版本。版本单一来源：`src/version.js`，与 `package.json` 一致（有测试）。 |
| **虚拟题集** | **题库 → ＋ 虚拟题集**：按标签跨所有题目文件夹筛选，保存为一个命名题集。标签来自导入题集的 taxonomy，以及共享的先手方/难度标签；可选择**任一标签**或**所有标签**并实时看到匹配题数。虚拟题集出现在题库和设置的训练题集下拉中，可点“练这个题库”、编辑名称/标签/匹配方式或删除。定义保存在 `settings.virtualCollections`，成员实时计算，因此导入新题集或删除题目后会自动更新。 |
| **题目编辑器** | **题库 → ＋ 新题**：摆子、记录着法与变化、评论、标记 Correct / Also correct，实时校验；本地 `npm start`/启动器可**保存到题库**（写入 `problems/`），静态构建可下载 SGF。不编辑已有题目；编辑器只做 19×19、黑先。 |
| **可移植格式** | `tsumego.collection`（文件夹：SGF + collection.json + taxonomy.json + licence/credit + 校验和）与 `tsumego.progress`（进度 JSON）。用 `tools/export-collection.mjs`、`import-collection.mjs`、`export-progress.mjs`、`import-progress.mjs`；详见 [docs/portable-bundles.md](docs/portable-bundles.md)。 |

![排行榜](docs/screenshots/32-leaderboard.png)

## 应用内导入题集（Library → Import collection）

不需要 Node 或服务器：在浏览器里选一个包含 `.sgf` 的文件夹（会递归扫描子文件夹），预览确认后导入。

- **读取**：自动检测 **UTF-8 → GB18030/GBK → Big5**（按 SGF 的 `CA[...]` 声明，`CA[big5]` 用 Big5 解码）并自动识别。
- **严格（Strict）**：只接受已可判题的 SGF —— 双方摆子齐全、主线有成功标记（`Correct` / `Also correct` / `恭喜答对`…）、所有着法合法；黑先/白先、单线/分支树都接受。
- **答案主线（Answer lines）**：适合只有答案的死活书 —— 只保留每个文件的**第一主线**，补上成功标记（终点），接受黑先/白先。转换规则：
  - 已有成功标记的终点保留标记；**中性**终点评论（如 `万年劫`）保留为 `Correct\n万年劫`；与成功冲突的失败评论会被替换为 `Correct`。
  - 被丢弃的**非主线变化**不会消失：存到该题的 `unresolvedVariations: [{ outcome: "unknown", moves: [...] }]`（从根开始的完整着法序列，若叶子有中性评论则带 `comment`），并给题目加标签 `variation-outcome-unknown`（facet `annotation`）。预览会显示影响多少行/文件。它们是给将来“变化编辑器”的**未知结果占位**，目前**不参与判题**（不会被当作正确着法；走上未知变化会作为普通错着处理）。
  - **题面提示**：优先根 `C[...]`；否则把 `GN[黑先/白先]` 与 `EV[分类]` 组合（如 `黑先 · 做活`）；`C` 只是黑先/白先时也可结合 `EV`。仅当这些都不可用时才使用占位 **`Unknown`** 并加 `goal-unknown`。例如 950 题中的 `950-688` 仍为 `Unknown`。
- **标签**：子文件夹名 → 一个 `theme` 标签；每题的 `primaryTag` 就是它所在子文件夹的 theme 标签（标签去掉开头的编号，如 `01做活` → `做活`）。此外从题面/`GN`/`EV` 推导 `side-black`/`side-white`、`goal-*`（白死/活/劫/胜/…）、`level-beginner|intermediate|advanced`；`goal-unknown` 仅用于完全无法得到题面的题。英文界面下 theme 标签保留原文件夹文字（中文），属于原文标签。**题库 → ＋ 虚拟题集**可按这些标签跨题集筛选；目前还没有独立的标签编辑器。
- **默认值**：题集名 = 所选文件夹名；题集 ID 由标题中的 ASCII 字母数字推导（如 `围棋死活1000题` → `1000`，`01基础力…` → `01`，纯中文标题 → `imported`）；可在导入前修改。ID 目前不能事后修改（移除后重新导入即可）。同一 ID 再导入会提示替换。
- **持久化**：只保存在**当前浏览器 IndexedDB**（不是 `problems/`，也不会上传）。刷新/重启浏览器后仍在，并与内置题集一起出现在题库中。每题的 ID 为 `<setId>-001…`（宽度随文件数），按相对路径自然排序（数字编号顺序与书号一致时即书序）；`source.file` / `source.number` 保留原文件名与编号。
- **练习**：导入后自动打开该分册；可直接点题或 `Train this set`。在题库里点任意题会把它所在分册设为训练分册（包括从“全部”点进来），评价后下一题留在该分册。
- **移除**：题库列表的导入题集行右侧有 **✕**，或题集页头部的 **Remove collection**；确认后从 IndexedDB 删除，清除其所有题目的保存进度，若是当前训练分册则回到“全部”。
- **数据规模**：IndexedDB 存 SGF 文本与元数据；一个 1000+ 题的题集约几百 KB JSON，容易容纳。
- **限制**：导入器不认识任意成功/失败用语（需改 `classifyComment()` / `src/collection-core.js`）；目前没有“所有变化都算正确”的配置、没有变化编辑器、没有标签编辑器（虚拟题集可按标签筛选）、没有在浏览器里导入 `.zip`/可移植 bundle；每题的导入来源/授权不出现在页脚（页脚仍显示内置 Go Game Guru 署名）。不要导入/分享无授权的棋谱。

## 设置一览

- **每日新题**（按用户）：5 / 10 / 15 / 20 / 30 / 50 / 全部。
- **下一题策略**（按用户）：题库顺序 / 随机 75% 新题 · 25% 错题。
- **训练分册**（按用户）：全部分册列表、“全部”或虚拟题集。
- **虚拟题集**：**题库 → ＋ 虚拟题集**；跨所有题目文件夹按标签筛选（Any / All），可编辑或删除；定义保存在设备级 `settings.virtualCollections`，成员随题库与标签实时重算。
- **界面语言**（设备级）：自动 / 中文 / English；也可用顶部 `中文 | EN`。
- **棋盘视图**（设备级）：局部（按棋子裁剪）/ 全盘（19 路）。棋盘下方始终显示两个选项。
- **棋盘报告卡片**（设备级）：开 / 关；开启时在侧栏显示裁剪大小、攻防角色、黑白子数、标签、初始 SGF 与 GTP 控制台。
- **主题**（设备级）：浅色 / 中间色 / 深色。
- **KataGo 引擎**（设备级）：开/关、可执行文件、模型 `.bin.gz`、GTP 配置、每手访问次数、**测试引擎**（实际启动并查询 GTP 名称/版本）。默认指向本机 `C:/katago/...`，换机器时需改路径；开启时先检查文件与本地桥接，失败会保持关闭并显示内联错误。仅本地 `npm start` / 启动器可用。
- **用户**、**备份**（导出包含所有本地用户进度的 JSON）、**导入备份**（确认后替换本机数据，兼容 v1 旧备份）、**重置当前用户进度**（保留偏好）。
- **版本**、问题与数据署名、快捷键说明。
- **快捷键**：`H` 提示 · `U` 撤销 · `S` 看答案 · 答对后 `1–4` 评价 · `Esc` 关闭弹窗。
- **键盘/触屏**：19×19 棋盘按 SGF 坐标；点击交叉点落子；非法/自杀/立即劫被拒绝。

## 答案树判题

SGF 的一个节点可有多个分支。`src/puzzle-model.js` 保守分类评论：

- **成功**：含 `恭喜` / `答对` / `佩服`，且不含失败词；或以 `Correct` / `Also correct` 开头。
- **失败**：`失败` / `没成功` / `不成功` / `未成功` / `重来` / `再做` / `再想` / `换种` / `换一种` / `不对` / `不行` / `错了` / `被吃` / `自杀` / `Almost correct` / `Wrong` 等。

`src/session.js`：合法但不在树中的着法 = 错误（记 1 次错）；非正确子分支 = 进入互动驳着变化（你走自己一方，对方自动应手；到末尾才计错并显示 ✗ 与“再试一次”）；正确子分支 = 接受，对方按第一子分支自动应手；到达成功节点或叶子即答对。只有第一主线、且已被导入器补上成功标记的题库按 `line` 判题（同样接受第一子分支）。

## 可选 KataGo 引擎

本地应用可以在你的着法**走出 SGF 记录的变化树**时，让 **KataGo 接手另一方**。默认**关闭**，在 **设置 → KataGo 引擎** 中配置：开/关、KataGo 可执行文件、模型文件、GTP 配置文件和每手访问次数。默认路径指向本机的 `C:/katago/...`；换机器时改路径即可。开启时应用会检查这些文件和本地引擎桥接是否存在：文件缺失或服务不可达时设置会保持关闭并显示内联错误。**测试引擎** 会实际启动 KataGo，并询问其 GTP 名称/版本。

- **仅本地**：引擎桥接由 `tools/serve.mjs` 提供（`npm start` 或 `Start Tsumego.bat`）。静态 `dist/` 部署没有引擎端点，会回退到普通训练流程。
- **什么时候接手**：记录的正解分支和记录的错误/驳着分支仍按 SGF 流程走；错误分支按上文互动驳着进行。只有走出 SGF 变化树之外的**合法着法**才把应手交给 KataGo。从此你在裁剪棋盘上以题目给定的一方（先手颜色）对阵 KataGo，之后每一手都经过引擎；你的落子立即显示在棋盘上，棋盘上方先显示“KataGo（白）思考中…”，随后显示“轮到你（黑）”，所以只有对手的应手是自动的。
- **屏幕指示**：开启引擎设置后，顶栏显示紧凑的 emoji 徽标，反映实际可用性：**🤖** 可用、**⏳** 检查中、**⚠️** 不可用；悬停/无障碍文本说明状态，点击打开设置的 KataGo 区域；关闭后徽标消失。引擎请求失败会把徽标改为不可用。
- **协议**：浏览器把生成的裁剪初始局面 SGF（`SZ`、`KM`、`RU[Chinese Counting]`、`PL`、`AB/AW`）与实际着法发给本地服务器。`loadsgf` 会应用 SGF 中声明的中国数子规则。服务器启动一个常驻的 KataGo **GTP** 进程，把 SGF 写入临时文件，发送 `loadsgf`，用 `play` 重放着法，并对玩家对面一方请求 `genmove`。双方连续停一手后，服务器重放同一局面并请求 `final_score` 判定胜者。GTP 命令层与 my-Sabaki 的引擎集成模式类似（一个常驻进程、载入局面、生成着法）。引擎对局只限裁剪范围；范围外的着法会被拒绝。
- **离开引擎对局**：引擎对局进行中隐藏提示与看答案。撤销会成对移除你的着法与 KataGo 的应手；没有引擎历史时回到 SGF 线路。下一题会离开本局。引擎对局不会到达 SGF 成功节点，因此不记录已解决卡片或 SRS 评价。
- **结束与结果**：进入引擎对局后，操作区会多出 **停一手 / Pass** 与 **认输 / Resign**。双方连续停一手结束对局：应用询问 GTP `final_score`（规则使用生成 SGF 中声明的 `RU[Chinese Counting]`；并使用带符号的 `KM`），把返回的黑/白胜方对应到你或 KataGo。KataGo 认输算你赢，你自己认输算 KataGo 赢。当 KataGo 胜时，结果卡只显示 **黑胜 / Black wins** 或 **白胜 / White wins**（按胜方颜色）；否则显示 **你赢了！** 或 **和棋**、原因以及有时的最终比分。停一手终局计分后，或任意一方认输后，应用都会读取 KataGo 带符号的 `whiteOwnership` 输出（+1 白、−1 黑），按归属从锁定的棋盘移除死子并在结果卡标注数量。此后棋盘锁定，其他控件只剩“下一题”。引擎对局结果不计入 SRS 评价历史。
- **回退**：如果引擎关闭、文件缺失、本地服务器不可达，或在引擎对局开始前请求失败，就使用普通训练流程（记录的分支按 SGF 驳着线走；树外着法给普通错误提示），并用 toast 说明 KataGo 不可用。如果已经开始的对局丢失引擎，会显示错误卡并保持局面不变，可以重试该手。

## 题目数据、署名与授权

- **Go Game Guru Weekly Go Problems**（Easy / Intermediate / Hard，各 140 题）© An Younggil 与 David Ormerod / Go Game Guru，
  授权 **CC BY-NC-SA 4.0**（非商业、署名、相同方式共享）；本地 `problems/` 与 `problems-data.js` 由 `tools/import-ggg.mjs` 从
  [gogameguru/go-problems](https://github.com/gogameguru/go-problems) 重建，**不在公开仓库中**。
- 其它来源（如个人参考书）的题集请确认授权，仅在本地个人使用；本仓库的 `Reference/`、`problems/`、`docs/screenshots/`、
  `docs/tsumego-assessment.md`、`tools/assessment/` 均被 `.gitignore` 排除，绝不要提交题谱或评测原文。
- 应用内只显示 `DATA.meta.credit`（设置 → 关于与页脚）。导入的题集不会自动显示其授权；若要公开分享混合题集，请更新
  `meta.credit`、`THIRD_PARTY_NOTICES.md` 与授权文件。
- 应用代码为 MIT（见 `LICENSE`）。
- 隐私：用户、进度与导入题集都只在本机浏览器（`localStorage` / IndexedDB），没有网络请求、统计、账号或云同步。

## 数据与可移植性

- 用户/进度：`localStorage['tsumego.v2']`（`version:2`，含 `users`、`activeUserId`、每位用户的 `cards/daily/history/stats/prefs`、
  设备级 `settings:{language, view, theme}`）。旧的 `tsumego.v1` 单用户数据会自动迁移。
- 导入题集：IndexedDB `tsumego.collections` 数据库，记录 `{setId, setTitle, profile, problems, sgf, taxonomy, importedAt}`。
- 设置 → **导出备份**（JSON）只含玩家数据（所有用户、进度、偏好、设备设置），**不含**导入的 SGF 题集；
  换电脑要带题集请用便携 bundle（`export-collection`/`import-collection`）或重新导入原 SGF 文件夹。
- 可移植 bundle、进度文件、CLI：详见 [docs/portable-bundles.md](docs/portable-bundles.md)；
  从任意 SGF 文件夹制作题集：[docs/making-a-tsumego-collection.md](docs/making-a-tsumego-collection.md)。

## 项目结构（摘要）

```
index.html / styles.css / app.js       页面、样式、打包后的应用（由 npm run build 重新生成）
problems/                              本地题谱数据（gitignored；不在公开仓库）
src/
  main.js                              界面与交互状态、渲染、事件、导入题集对话框
  puzzle-model.js                      SGF → 题目模型、答案树分类
  collection-core.js                   共享导入/转换核心：UTF-8/GB18030/Big5、strict/answer-line、标签/taxonomy
  user-collections.js                  浏览器 IndexedDB 的导入题集存储
  role-inference.js                    棋盘报告的攻击方/防守方启发式推断
  komi.js                              裁剪 SGF 的攻击方-防守方贴目（按 SGF KM 取正负）
  session.js                           解题状态机（互动驳着、引擎续弈、提示、撤销、看答案）
  srs.js                               间隔重复与队列
  selection.js                         下一题策略：题库顺序 / 随机
  users.js                             本地用户、备份、统计、设置
  symmetry.js                          8 个棋盘对称形态
  editor-model.js                      题目编辑器模型
  board-svg.js / i18n.js / version.js  棋盘渲染 / 中英文 / 版本
tools/                                 导入器、编辑器保存、可移植格式、打包、e2e、启动器、评测脚本
  gtp.mjs / engine-service.mjs         KataGo GTP 客户端与本地引擎桥接（仅 npm start / 启动器）
docs/README.zh-CN.md                   英文详细文档的中文导读
tests/                                 node --test 测试（116 项）
docs/                                  详细文档（英文）；中文导读见上
docs/screenshots/                      文档截图（gitignored）
```

## 测试与发布

```powershell
npm test              # 116 项：题模/会话/SRS/用户/导入核心/互通格式/编辑器等（数据相关在无题谱时自动跳过）
npm run e2e           # 304 项真实浏览器检查（Chrome/Edge headless；需要本地示例数据）
npm run verify:live   # Windows 启动器生命周期检查
npm run build         # src/ → app.js
npm run site          # → dist/ 可部署静态站点
```

- `npm run e2e` 依赖本地 420 道 Go Game Guru 数据（`ggg-easy-001` 等）；没有时跳过。`npm test` 的数据相关用例也会在无数据时跳过。
- 单元测试还覆盖互动驳着流程、GTP 坐标、`final_score` 与 `whiteOwnership` 解析、引擎配置与状态检查、komi 公式、攻守角色推断、虚拟题集与多用户启动选择等；e2e 覆盖棋盘报告（裁剪大小/子数/标签/只读 SGF/KM/角色/控制台与开关）、互动驳着、KataGo 设置与开关徽标（不启动真实模型）、虚拟题集的创建/编辑/删除/训练、启动时选择玩家、排行榜等。
- 发布：把 `dist/` 的内容上传到 GitHub Pages / Netlify / Cloudflare Pages 等任意静态托管即可。**不要**把 `problems/`、本地题谱、`Reference/`、截图或评测原文提交到公开仓库。
- 详见英文 [README.md](README.md) 与：
  - [docs/making-a-tsumego-collection.md](docs/making-a-tsumego-collection.md) — 从 SGF 文件夹到可分享题集
  - [docs/adding-puzzle-collections.md](docs/adding-puzzle-collections.md) — `tools/import.mjs` 与多题集
  - [docs/portable-bundles.md](docs/portable-bundles.md) — 题集/进度可移植格式与 CLI
  - [docs/sgf-comment-markers.md](docs/sgf-comment-markers.md) — 成功/失败评论用语
  - [docs/sgf-ff4-assessment.md](docs/sgf-ff4-assessment.md) — 现有数据的 FF[4] 检查

## 已知限制 / 后续

- 这是**本地**应用：没有服务器账号或云同步；用户只是本机份数，**排行榜只比较本机用户**。
- 导入题集只在当前浏览器；没有云同步、多端合并、导入题集授权展示或在浏览器导入 ZIP/便携 bundle 的界面；移除功能已有（见上）。
- 没有变化结果编辑器；`Unknown` 占位（额外变化）目前不参与判题。虚拟题集可按标签筛选，但还没有标签编辑器。
- KataGo 是可选**离线对手**，不是答案验证器：只通过本地 Node 服务器运行、只能在裁剪棋盘内续弈，引擎对局不会被记为已解决或加入 SRS 评价。静态托管没有引擎端点。
- 编辑器只支持 19×19、黑先的**新题**；不支持编辑已有/内置题目或任意 SGF 属性、标记、其它棋盘、引擎分析。静态托管下编辑器只能下载 SGF（保存到题库需要本地 Node 服务器）。
- 无 PWA service worker；无跨设备同步；依赖浏览器的 `localStorage` / IndexedDB / `file://` 行为（推荐 Chrome/Edge）。
- 更多英文细节、截图与开发说明见 [README.md](README.md)。
