## [0.2.28] - 2026-12-29

### Fixed
- **ai-card 远程项目写回快照**：`ensureAiCard` 对远程 GitHub 项目只把新 README PUT 到 GitHub，没写回本地快照 → 后续 `npm-publish` / `modelscope-sync` 仍用旧 README（无 AI 卡片）发布。现在 PUT 成功后同时 `writeFileSync(rdPath, next)` 写回快照 README。

## [0.2.27] - 2026-12-26

### Changed
- **「市场机会雷达」2.0 重做**（原「市场空白机会」全部为 0 且看不懂）：
  - **修根因**：GitHub 搜索没带 token 被限流 → 返回空 → 需求/竞争全 0。现在 GitHub 搜索带 token（`GITHUB_TOKEN`/`GH_TOKEN` 或 `gh auth token`）。
  - **不再拿 npm search 的 total 当供给**（几十万是模糊匹配总数）。新口径：**需求热度** = GitHub 前 5 仓库 ★ 合计换算 0–100（10 万★=100），另参考 npm 前 5 月下载（1000 万=100）、魔搭前 5 下载；**竞争强度** = GitHub 第 1 名 star 换算 0–100；**机会分** = 需求热度 ×（1 − 竞争强度/100）。
  - **数据缺失标「—」/「数据不足」**，不再把没取到当 0；判断分级：机会大（≥60）/ 有机会（≥30）/ 竞争激烈（≥15）/ 需求不足 / 红海。
  - **npm 相关性过滤**：按细分词命中筛选（≤2 词全命中、≥3 词命中过半），剔除 assistant-ui、cargo-ai 之类假阳性。
  - **默认细分清理**：过滤 github / npm / dsh / 看板 等项目 tag 垃圾词，保留有意义的细分方向。
  - **UI 重写**：列改为 细分方向 · 需求热度(0–100) · 竞争强度(0–100) · 机会分 · 判定 · 依据与建议；顶部有「怎么读」说明，悬停看原始依据（GitHub 前 5 ★合计、npm 前 5 月下载、魔搭前 5 下载、头部第 1 名 ★）。

### 验证
- 新增 `verify-market-gaps.mjs`（打分公式/无数据不装 0/npm 相关性过滤/默认细分清理/端到端字段）ALL PASS；其余 5 个验证脚本全部 ALL PASS。

## [0.2.26] - 2026-12-25

### Changed
- **「项目介绍 · AI 介绍卡」改为 工作流步骤 + SKILL 驱动（不写死程序）**：
  - 撤销 0.2.25 的 `project-intro` auto-publish 硬编码同步实现（不再把 GitHub About / 魔搭简介的摘要文案与调用写死在程序里）。
  - 一键上架模板（`tpl-deploy-all`、`tpl-dsh-plugin`）的 `project-intro` 改为 blocking 的 **manual** 步骤：`guide` 指向 SKILL「steward-project-intro」，由 AI 按 SKILL 执行；完成后用 `steward_release_manual` 回填 passed。
  - 新增 **SKILL** `skills/steward-project-intro/SKILL.md`（随包发布，并安装到 `~/.dsh-home/skills/steward-project-intro/SKILL.md`）：写明必须达成的结果（GitHub 仓库 About description + ai-card topic、魔搭数据集简介、npm/npmmirror README、DSH 市场 README 都要有 AI 介绍卡与当前版本）、步骤、接口（gh api / 魔搭 OpenAPI）与注意事项。
  - 未回填该 manual 步骤前 run 不完成、不生成 release 与 listing（blocking 强制要求每个市场/仓库都写好项目介绍）。

### Removed
- `project-intro` auto-publish action 及 `buildAiIntroCard` / `syncGithubAiIntro` / `syncModelscopeIntro` / `projectIntroSync` 硬编码函数；`ai-card` 步骤恢复为只负责 README AI 卡片（含当前版本）的校验/更新。

### 验证
- `verify-project-intro.mjs` 重写：模板 manual/blocking/guide→SKILL、SKILL 内容、无 auto action、manual 执行→回填 passed 全部通过；verify-remote / verify-modelscope 改为「deployAll 停 manual → 回填 → run 完成→自动上架」流程，全部 ALL PASS。

## [0.2.25] - 2026-12-25

### Added
- **一键上架新增必需步骤「project-intro · 项目介绍（AI 介绍卡）」**（blocking，每次一键部署/更新自动执行）：
  - 从 README 的「AI 卡片」生成 ≤350 字符的「AI 介绍卡」摘要（`buildAiIntroCard`：含「AI 卡片（AI Usage Card）」、功能清单、如何使用、当前版本），写入各仓库/市场的介绍字段：
    - **GitHub 仓库 About description**（+ 自动补 `ai-card` topic）；
    - **魔搭（ModelScope）数据集简介** description（保留 UNLICENSED 许可提示）。
  - 核验 README 的 AI 卡片含当前版本、npm / npmmirror registry README 含 AI 卡片；任一不通过 → 步骤 failed 并阻断发布。
  - 模板 `tpl-deploy-all` 与内置 `tpl-dsh-plugin` 加入该步骤（位于 github-release 之后、market-pr 之前）。
  - `ai-card` 步骤在卡片已就绪时也会同步 GitHub 仓库介绍（幂等，已最新则不重复写）。

### 验证
- 新增 `verify-project-intro.mjs`（摘要生成 ≤350、模板 blocking、GitHub About + topics、魔搭简介、npm/npmmirror README 核验、幂等、缺卡片阻断）ALL PASS；原有 4 个验证脚本全部 ALL PASS。

## [0.2.24] - 2026-12-25

### Fixed
- **魔搭大包推送被拒（非 LFS 文件 >10 MiB）**：`modelscope-sync` 之前对所有 tgz 都追加「排除 LFS」规则；当包大于 10 MiB（如应用图纸库 0.3.8 约 10.26 MiB）时被魔搭 pre-receive  hook 拒绝（`contains non-LFS files larger than 10 MiB`）。现在按文件大小分流：
  - ≤10 MiB：维持原策略（排除 LFS，普通 clone 直接拿到 tgz）；
  - >10 MiB：保留魔搭默认 `*.tgz filter=lfs` 规则，并在克隆仓库执行 `git lfs install --local`，让大包走 Git LFS 推送（摘要注明「大文件走 Git LFS」）。
  - 本机 git-lfs 不可用时报明确错误（不再误报「推送失败」）。

## [0.2.23] - 2026-12-25

### Added
- **魔搭一项目一仓库（全部项目都能同步到魔搭）**：`modelscopeRepoFor` 不再固定 `chendb/dsh-project-steward`，改为按项目解析：`project.modelscopeRepo` → 环境变量 `STEWARD_MODELSCOPE_REPOS`（包名映射）→ 全局覆盖 → 由 GitHub 仓库名 / npm 包名末段推导 `<owner>/<name>` → 默认值。项目 schema 新增可选字段 `modelscopeRepo`。
- **魔搭仓库自动创建**：`modelscope-sync` 探测到魔搭 OpenAPI 明确返回 404 时，用令牌创建同名公开数据集仓库（幂等），再推送 tgz + README + LICENSE；网络错误/非 OpenAPI 响应不会误触发。

### 验证
- `verify-modelscope.mjs`（含新建仓库探测不影响 mock 端到端）、`verify-remote.mjs`、`verify-modelscope-stats.mjs`、`verify-modelscope-features.mjs` 全部 ALL PASS；新增多项目 `modelscopeRepoFor` 推导用例通过。

## [0.2.22] - 2026-12-25

### Fixed
- **魔搭竞品排除自身**：项目备注里没写魔搭地址时，自家同名的魔搭数据集（如 chendb/dsh-project-steward）会被当成竞品。现在把 npm 包名末段、GitHub 仓库名、项目名英文词都作为「魔搭自身仓库短名」集合，凡魔搭数据集 id 的 repo 短名与自身同名的一律排除；项目备注/配置里有魔搭地址时仍按地址与 owner 排除。

## [0.2.21] - 2026-12-25

### Fixed
- **魔搭竞品检索召回**：产品名常是中文（如「Project Steward · 项目管家」），魔搭数据集按英文仓库 id 检索，直接用中文项目名搜索会 0 命中。竞品发现改为多关键词检索：项目名中的英文短语 / 带连字符的英文词组 / GitHub、npm、魔搭地址里的仓库名（如 dsh-project-steward）/ 非泛词英文词（steward），去重后最多 4 个关键词；泛词（project / plugin / app / tool / board / manager / dsh）不单独作为检索词，避免召回大量不相关数据集。

## [0.2.20] - 2026-12-25

### Added
- **魔搭全功能同步（不只统计）**：魔搭在管家每个功能里都与 npm / GitHub 同等对待——
  - **竞品分析**：竞品发现新增魔搭数据集搜索（OpenAPI `/openapi/v1/datasets?search=`），与 npm、GitHub 三源合并去重；魔搭竞品的 downloads / likes 作为下载量 / 热度参与对比，并自动排除自己的魔搭仓库（含同账号）。
  - **市场空白**：供给统计 = npm + GitHub + 魔搭；需求/竞争代理加入魔搭 likes；证据列表含魔搭仓库。界面文案同步为「实搜 npm + GitHub + 魔搭」。
  - **渠道说明**：`CHANNEL_RULES` 新增 `model-community`（README / description / LICENSE），渠道说明核对与补齐（缺 LICENSE 自动补 MIT）支持魔搭。
  - **渠道扫描导入**：按账号扫描魔搭数据集仓库，发现自己的魔搭仓库并标记载管状态。
  - **竞品对比口径修正**：`popularity/stars` 改为 GitHub stars + 魔搭 likes（同口径，不再用浏览数对 star）；npm 竞品无 star/download 字段时不按 0 拉低中位数；新增 `stars` 维度；功能矩阵首行填入我的真实下载量；界面竞品表新增「来源」列（npm / GitHub / 魔搭）。

### 验证
- 新增 `verify-modelscope-features.mjs`（竞品发现三源、魔搭除外自身、热度口径、市场空白供给、渠道说明规则、渠道扫描导入）全部 PASS；`verify-remote.mjs`、`verify-modelscope-stats.mjs` 回归 ALL PASS。

## [0.2.19] - 2026-12-25

### Added
- **魔搭（ModelScope）全链路统计接入**：新增 `model-community` 采集适配器（公开 OpenAPI `GET https://modelscope.cn/openapi/v1/datasets/{owner}/{repo}`），定时采集魔搭仓库累计下载量与点赞数写入台账 `metrics`；`/api/summary`、`/api/projects`、`/api/trend`、网站作品展示全部联动。
- **近 7 天趋势新增「魔搭」指标**：每日新增 = 相邻两日累计快照差值（采集间隔向前填充；无观测不臆造增量）；`summary` 新增 `modelscope` / `modelscopeCumulative`；表格新增魔搭列；`verify-modelscope-stats.mjs` 专项验证。

### Changed
- 下载合计 = npm + npmmirror + 魔搭（DSH市场仍为同口径参考快照、不重复计入）；分渠道明细新增魔搭行（顺序 npm → npmmirror → 魔搭 → GitHub → DSH市场）；魔搭只提供累计口径，分渠道明细「昨日」显示「—」。
- `/api/projects` 与网站作品展示的下载合计改为同样不重复计入 DSH 市场快照；竞品分析热度口径修正为每渠道最新快照、排除 DSH 市场参考快照。
- README 清理历史遗留的重复 AI 卡片片段、补全「如何使用」，功能清单与适用版本更新至 v0.2.19。

## [0.2.18] - 2026-12-25

### Added
- **一键部署全市场新增「魔搭同步（modelscope-sync）」步骤**：发布流水线自动把当前版本推送到魔搭社区数据集仓库 chendb/dsh-project-steward（国内镜像），版本来源仍是 GitHub 发布的版本（npm 包即该 tag 的发布产物）；推送后魔搭渠道自动建/迁移 listing 为 listed。
  - 步骤：取当前版本 tgz（本地 npm pack，失败回退从 npm 下载）→ 匿名克隆魔搭仓库 → 为当前 tgz 追加 .gitattributes 排除规则（魔搭默认把 *.tgz 路由到 Git LFS，普通 clone 只会得到指针）→ 放入 README/LICENSE、仅保留当前版本 tgz → 提交推送，输出全部脱敏。
  - 令牌：STEWARD_MODELSCOPE_TOKEN 环境变量或 STEWARD_MODELSCOPE_TOKEN_FILE 指向的令牌文件；不进日志/台账/git。未配置令牌时该步骤失败但不阻断其余渠道（可重跑）。
  - dry-run 下只显示 [dry-run] 魔搭同步，不真实推送、不建 listing。

### Fixed
- deployAll 渠道类别映射与 _platformUrl 支持 model-community（魔搭）渠道；publishActions / 内置模板 / 	pl-deploy-all 模板同步加入 modelscope-sync。
# Changelog

本文件记录 `@chendb888/dsh-project-steward`（项目管家）逐版本变更。
格式参考 [Keep a Changelog](https://keepachangelog.com/)，版本遵循 [SemVer](https://semver.org/)。

## [0.2.17] - 2026-12-24

### Fixed
- **修复 DSH市场 下载量被重复计算（下载合计虚高）**：DSH市场的「下载」= 官方插件市场统计快照，本身就是 npm + npmmirror 的合计；之前 `storeSummary` 的近 7 天曲线又把 npm + npmmirror + DSH市场 三行直接相加，同一份下载被算了两次（例如项目管家显示 8,520 + 858 + 7,398 = 16,776，实际应为 8,520 + 858 = 9,378）。
  - 下载合计、累计下载、昨日合计现在只统计 npm + npmmirror 等实际下载渠道，DSH市场通道值保留展示并标记 `countedInTotal: false`（参考快照，不计入合计）。
  - 昨日：DSH市场昨日仍 = npm 昨日 + npmmirror 昨日（参考），但昨日合计不再重复累加。
  - 近 7 天增长曲线：下载合计 = npm + npmmirror；DSH市场从曲线指标切换列表中移除（表格保留市场参考列），并更新图例说明。
- 回归测试新增「DSH市场不计入下载合计（不重复计算）」与「近 7 天下载合计 = npm + npmmirror」检查。

## [0.2.16] - 2026-12-23

### Changed
- 调整近 7 天面板比例，与其他面板协调：曲线图最大宽度 680px（不再随页面拉宽放大）、高度 180；汇总卡片缩小为 18px 数字、更紧凑内边距。
- 「较前 7 天」改为显示绝对增量（如 `+14,634`，附前 7 天数值），不再显示夸张的百分比（如 +1847.7%），与页面其他数字风格一致。

## [0.2.15] - 2026-12-23

### Fixed
- **修复店铺页面无法显示**：0.2.13 新增的近 7 天曲线面板里表头引用了未定义的 `cols` 变量，渲染时抛出 ReferenceError 导致整个店铺页白屏。现已改为内联表头数组，并加入 TrendPanel 渲染测试（有数据 / 无数据两种情况）。

## [0.2.14] - 2026-12-23

### Changed
- 增长曲线「较前 7 天」环比文案：涨幅超过 999% 显示 `>+999%`，跌幅超过 99% 显示 `<-99%`，避免新项目前期基数很小时出现几万%的夸张数字。

## [0.2.13] - 2026-12-23

### Added
- **最近 7 天数据与增长曲线**：店铺概况新增「📈 近 7 天数据与增长曲线」面板：
  - 每日新增数据：下载合计 / npm / npmmirror / DSH市场 / GitHub 浏览 / GitHub 克隆 / 留言（累计快照），含 7 天合计行与日期明细表。
  - 增长曲线图：SVG 平滑曲线 + 面积图，可切换指标（下载合计 / npm / npmmirror / DSH市场 / 浏览 / 克隆），可勾选「累计曲线」查看累计增长。
  - 汇总指标：近 7 天合计、日均、峰值日、较前 7 天环比；支持切换「全部项目（合计）」或单个项目。
- 新接口 `GET /project-steward/api/trend?days=7`（`service.statsTrend`）：npm / npmmirror 通过官方 range API 取每日下载（失败时回退台账「昨日」值），DSH市场 = npm + npmmirror 同日之和（同口径），GitHub 浏览/克隆取 traffic API 每日新增；内存缓存 10 分钟，采集后自动失效。
- 回归测试新增「近 7 天」5 项检查（窗口、range API 每日值、市场同口径、汇总、台账回退）。

## [0.2.12] - 2026-12-23

### Changed
- **分渠道明细「昨日」列统一为单个数字**：不再对 GitHub 行显示「浏览 0 / 克隆 0」双行文字；所有渠道昨日列都只显示一个数字（GitHub 无下载指标显示 0），昨日浏览/克隆改为鼠标悬停提示（title）。

## [0.2.11] - 2026-12-23

### Changed
- **统计数据缺省统一显示 0，不再显示「—」**：下载 / 昨日 / 浏览 / 克隆 / 留言 / 收入等统计位置，渠道不提供该指标时显示 0（例如 npm、npmmirror、DSH市场的浏览/克隆/留言，GitHub 的下载）。
- 概览卡片「浏览 / 留言 / 克隆 / 累计收入」与今日增幅（昨日增加）缺失时也显示 0 / +0；竞争对比表的 stars/downloads 缺失显示 0。
- 图例更新：渠道本身不提供的指标统一显示 0（不是缺失）。

## [0.2.10] - 2026-12-23

### Fixed
- **npm「昨日」瞬时 0 不再清零**：npm last-day 数据滚动更新时偶尔返回 0，之前会把已采集的昨日值覆盖成 0。现在若 last-day 为 0 先用范围接口同一天的值校正，仍为 0 则取范围里最近一个有数据的日期。
- **npmmirror「昨日」**：last-day 返回 0 时重试（最多 3 次）。
- **DSH市场「昨日」**：改由汇总时用 npm 昨日 + npmmirror 昨日同口径推导（`marketYesterdayNpm` / `marketYesterdayNpmmirror`），不再额外请求两个接口，也不受瞬时失败影响；`昨日合计` 与 `下载合计` 同口径（=各渠道之和）。
- 回归测试新增 npm 昨日瞬时 0 校正、市场昨日同口径推导检查（共 84 项 ALL PASS）。

## [0.2.9] - 2026-12-23

### Fixed
- **各渠道「昨日」统计补全**（原来只有 npm 有昨日数据）：
  - **npmmirror**：采集新增 `last-day` 接口，写入 `downloadsYesterday` / `downloadsLastDayMs`（与 npm 同口径，约 1 天延迟）。
  - **DSH市场**：官方市场 `downloads` = npm + npmmirror 的 30 天合计（`downloadsNpm` / `downloadsNpmmirror` 与两渠道 `last-month` 一致），因此市场渠道昨日 = npm 昨日 + npmmirror 昨日；新增 `downloadsYesterday`、`marketYesterdayNpm`、`marketYesterdayNpmmirror`。
  - **GitHub**：保留 `viewsYesterday` / `clonesYesterday`（traffic API），明细表「昨日」列显示「浏览昨日 / 克隆昨日」。
- 前端「销售统计」渠道明细表：「昨日」列现在覆盖 npm / npmmirror / DSH市场；DSH市场下载单元格 hover 显示官方统计窗口与 npm + npmmirror 拆分；图例说明各渠道昨日口径。
- 回归测试新增「npmmirror 下载+昨日」「DSH市场昨日 = npm昨日+npmmirror昨日」检查（共 83 项 ALL PASS）。

## [0.2.8] - 2026-12-23

### Changed
- **AI 卡片融入「🧬 版本管理」**：移除独立的左侧「🧠 AI 卡片」页面；在版本管理页顶部集成 AI 卡片区块（只读展示 + 「🔄 检查」+「展开全部 / 检查内容」），用户只需要看到和检查，不需要单独操作。AI 卡片是版本管理中的一个子功能。
- **AI 卡片由 AI 自动完成**：发布工作流里的 `ai-card` 步骤由「只检查」改为「自动生成/更新」（auto-publish）：若 README 缺少 AI 卡片或未包含当前发布版本号，自动根据 README 的功能/使用章节生成并写入 README（本地 git 自动提交 / 远程 GitHub API 提交），然后才继续发布；用户只需在版本管理页查看与检查。
- AI 卡片自动生成内容包含：全部功能清单、如何使用（含「不会用怎么办」给 AI 的指引）、当前版本号；旧模板（已有项目）会在下次一键部署时自动升级。

## [0.2.7] - 2026-12-23

### Fixed
- **DSH 市场采集失败时不写入 0，运营数据不再减半**：官方市场 `plugins.json`（约 22MB）偶发网络失败时，过去采集器会把所有项目的 DSH 市场下载量写成 0（市场渠道 6040 → 0，导致「下载合计」直接减半）。现在：
  - 抓取市场索引失败会重试 3 次（间隔 4 秒）；
  - 仍失败时优先使用过期缓存，无缓存则**跳过写入**（保留上一次有效数据，不再用 0 覆盖）；
  - 索引里找不到该项目时也跳过写入（不把缺失当成 0）。
- 已修复本次被写成 0 的 2026-12-23 DSH 市场记录，等待下次采集写入真实数据。
- `verify-remote.mjs` 新增市场抓取失败保护检查（共 80 项 ALL PASS）。

## [0.2.6] - 2026-12-22

### Added
- **AI 卡片（功能说明）**：每个上架项目的 README（项目介绍）必须包含「AI 卡片（AI Usage Card）」章节：列出全部功能、如何使用、不会用时怎么办，并写明当前版本号；供 AI 搜索/读取并在用户「不会用」时按卡片教学（类似项目 /help）。
- 新增发布前门禁 `ai-card`（加入一键部署工作流与 dsh-plugin 模板）：README 缺 AI 卡片、内容过短、缺「功能」或「使用」部分、未包含当前发布版本号 → 阻断发布。
- 新增左侧「🧠 AI 卡片」页（查看/生成 README 用模板/维护卡片）与工具 `steward_ai_card`（读取）/ `steward_set_ai_card`（保存草稿）。
- README 顶部的 AI 卡片章节（含 v0.2.6 功能与用法说明）。

## [0.2.5] - 2026-12-22

### Changed
- **统一双语命名格式**：所有项目名统一为「English Name · 中文名」（英文在前、中文在后）：
  - `Project Steward · 项目管家`
  - `Project Board · 项目白盒看板`
  - `Application Blueprint Library · 应用图纸库`
  项目备注同步统一为中英关键词标注。
- 项目管家 README 标题、包描述、meta 标题/说明改为英文在前中文在后；看板与图纸库的 README 标题与包描述、meta 也同步改为同一双语格式（分别发布新版本 0.6.16 / 0.3.6）。

## [0.2.4] - 2026-12-22

### Changed
- **版本管理布局改为竖向列表**：仪表盘「版本管理」不再是横向卡片（项目多时会挤压），改为可滚动竖排列表；点任一项目可直接进入它的版本管理页。
- **项目名全部改为中英文双语**（便于中英文用户搜索）：项目管家 · Project Steward、@chendb888/dsh-project-board · 项目白盒看板、dsh-application-blueprint-library · 应用图纸库；项目说明补充中英文关键词。
- **顶部搜索框可用**：在商品货架页按中英文项目名 / 说明 / 标签实时过滤项目。
- 包描述、meta 标题/说明、关键词改为中英双语（npm / DSH 市场检索更容易命中）；README 增加英文介绍。

## [0.2.3] - 2026-12-22

### Changed
- **版本说明改为发布前门禁**：一键部署工作流里的 `release-notes`、`readme-exists`、`changelog-nonempty` 三步改为阻塞步骤；`release-notes` 在既没有 CHANGELOG 版本小节、也没有 GitHub Release notes、也没有可汇总的 git / GitHub 提交记录时直接失败（不再写占位、不再生成 CHANGELOG/README），整条工作流阻断，后续 npm / GitHub / 市场发布步骤不会执行。
- `deployAll` 遇阻塞步骤失败即停止后续步骤，结果标注「发布前门禁未通过」；上次被阻断的同模板工作流在重新发起时自动取消清理，修正说明后可直接重跑。
- 说明：若能自动从提交记录生成并写入 CHANGELOG/README（发布前已写好）仍视为通过；真正找不到依据时才阻断，需先在版本管理里「✏️ 编辑说明」或手写 CHANGELOG/README。
- `verify-remote.mjs` 新增发布前门禁检查（共 78 项 ALL PASS）。

## [0.2.2] - 2026-12-22

### Added
- **版本说明手动编辑**：版本管理页每个版本新增「✏️ 编辑说明」按钮，弹窗内多行编辑该版本说明并保存；写入台账 `release.changelog`（无 release 记录则补建，发布时间取 npm 发布时间）。
- `POST /project-steward/api/versions/notes`：带 `notes` 字段为手动保存（`setVersionNotes`），不带则自动补全（`fillVersionNotes`）；新增工具 `steward_set_version_notes`。
- 版本管理定向测试新增手动编辑检查（ALL PASS）。

## [0.2.1] - 2026-12-22

### Added
- **无版本说明的处理**：版本列表对缺更新说明的版本显示「⚠ 无版本说明」徽标与「✨ 自动补全说明」按钮，回滚确认框也会对该版本额外警告。
- 新增 `steward_fill_version_notes` 工具与 `POST /project-steward/api/versions/notes`：按「GitHub Release notes → 相邻版本之间的 git / GitHub 提交记录 → 兜底占位」顺序自动补全版本说明，写入台账 `release.changelog`（无 release 记录时补建，`releasedAt` 取 npm 发布时间）；返回来源标记（github-release / commits / placeholder）。
- 完全找不到依据时写入「该版本未找到对应的 Release 说明或提交记录，请手动补充更新内容」占位，不编造内容。
- 新版本仍由一键部署工作流第一步 `release-notes` 在发布前自动写好 CHANGELOG / README，本功能用于历史缺失版本与事后补全。
- 版本管理定向测试新增补全逻辑检查（ALL PASS）。

## [0.2.0] - 2026-12-22

### Added
- **版本管理（跨版本回滚）**：新增侧边栏「🧬 版本管理」页面——选择项目查看全部版本（npm 已发布版本 + 发布台账，按版本降序），显示版本号、发布日期、版本更新说明（来自 CHANGELOG / 台账）、徽标（当前版本 / npm 最新 / 仅台账 / npm 已发布）；可切换「最近 5 个 / 最近 10 个 / 全部」（历史版本不删除，视代码库 / npm 历史而定）；页面顶部显示当前版本、npm 最新版本、总版本数。
- 每个非当前版本提供「↩ 回滚到此版本」按钮（ConfirmDialog 需填写原因）；仪表盘新增「🧬 版本管理」卡片（各项目当前版本 + 查看/回滚入口）；商品详情抽屉顶部新增「🧬 版本」按钮。
- 回滚实现：npm `dist-tag add <pkg>@<version> latest`；npmmirror 校验 latest 跟随（重试）；GitHub 将对应 Release 标记为 Latest（没有 Release 时用 tag 现建并设 Latest）；DSH 市场跟随 npm latest（官方探测后生效）；不删除任何已发布版本与代码历史。回滚在台账写 `project.currentVersion` 与「版本回滚：旧→新」事件，项目/货架显示当前版本。
- 发布工作流完成后自动写入 `currentVersion`；`/api/projects` 的 lastRelease 优先当前版本。
- 工具与接口：`steward_versions` / `steward_rollback`；`GET /project-steward/api/versions`、`POST /project-steward/api/rollback`。
- `verify-remote.mjs` 77 项 ALL PASS；另通过版本管理定向测试（列表/回滚/dryRun/limit）。

## [0.1.27] - 2026-12-20

### Fixed
- **下载量突然变成 0**：npm 下载统计每天滚动更新时会短暂返回全 0（采集时正好撞上），`npm-registry` 适配器直接把它写进当天指标，覆盖了此前数据（项目管家 npm 下载从 1,000+ 变成 0）。现在采集失败/全 0 会重试 3 次（间隔 5s），仍为 0 时不写入指标（保留上一次有效数据），不再把当天覆盖成 0。
- 说明：同时段 npm 官方数据出现大幅增长（项目管家 12-18 949、12-19 2,396，近 30 天合计 4,521），镜像与官方市场快照会稍后跟随更新；重启后自动补采即可显示最新真实值。
- `verify-remote.mjs` 新增 npm 全 0 保护检查（共 77 项 ALL PASS）。

## [0.1.26] - 2026-12-19

### Fixed
- **竞品发现把自己的项目当竞品**：原来只排除 `project.name` 完全相等的候选；项目改名或项目名与 npm 包名不同（如「项目管家」vs `@chendb888/dsh-project-steward`、改名前的 `@chendb888/dsh-project-board`）时，自己的 npm 包 / GitHub 仓库被列为「同类竞品」，导致雷达图与功能矩阵里出现两个“我的项目”。
- 现在按自身身份集合排除：项目名、notes 里的 npm 包名（含旧名）、GitHub owner/repo、npm scope / publisher、同账号下的其他仓库/包。
- 已重新生成三个项目的竞品报告（项目管家 9 个、看板 9 个、图纸库 9 个），雷达图与功能逐项对比不再包含自己。
- `verify-remote.mjs` 新增竞品排除自身检查（共 76 项 ALL PASS）。

## [0.1.25] - 2026-12-19

### Added
- **一键部署工作流自动写版本更新说明**：新增第一步 `release-notes`（publishAction `release-notes`，模板 `tpl-deploy-all` 自动升级）：若 CHANGELOG.md 无当前版本小节或 README.md 无当前版本号，会
  - 优先复用 CHANGELOG 中已有的条目；没有则从本地 git 提交（上一 tag 之后）或远程 GitHub commits API（上一次 Release 之后）按新增/修复/其他汇总生成条目；
  - 写入 CHANGELOG.md（首个版本标题前插入）与 README.md（写入/追加「版本更新说明」章节）；
  - 本地 git 项目自动 commit（随后由 `github-push` 推送）；远程 GitHub 项目经 GitHub API 提交；快照同步更新（npm 包内 README 等）；
  - 若 README/CHANGELOG 已写好当前版本则跳过，不覆盖手写内容。
- 之后 `readme-exists` / `changelog-nonempty` 校验、`release.changelog` 与 GitHub Release notes 都使用这份更新说明。
- 模板 `tpl-deploy-all` 版本升级：已有模板在下次一键部署时自动更新步骤。

## [0.1.24] - 2026-12-19

### Fixed
- **Windows 下工作流的 npm 发布失败**：`defaultRunCmd` 在 Windows 用 `shell:false` 调 `npm`（实际为 `npm.cmd`）会 ENOENT，导致一键部署工作流 `npm-publish` 永远失败（图纸库 0.3.5 同步时暴露）。现 Windows 用 `shell:true`。
- `deployAll` 返回的渠道结果中 `listingId` 缺省为 `null`（避免 undefined 导致结果序列化异常）。
- `verify-remote.mjs` 仍为 75 项 ALL PASS。

## [0.1.23] - 2026-12-18

### Fixed
- **远程源码项目缺少「多维对比雷达图」**：竞品扫描读取本项目 README 时原来直接用 `project.rootPath`（GitHub / npm URL 对远程-only 项目无法按本地路径读取）→ 特征对比 `featureComparison` 生成失败、雷达图与功能对比矩阵缺失（图纸库项目即属此情况）。现改为远程项目先 `ensureSnapshot` 拉取源码快照，再从快照读 README 生成 `featureComparison.radar`；重新扫描即可出现雷达图。
- 已重新生成图纸库（p-mxrmwfuq-e363）的竞品报告（9 个同类竞品，雷达图 6 条系列）。

## [0.1.22] - 2026-12-18

### Fixed
- **版本更新说明提取截断**：按标题层级截取到下一个同级/更高级标题（保留 `### Added / ### Fixed` 等小节），修复 GitHub Release notes 与 release.changelog 只有标题行的问题（v0.1.21 同步时发现的缺陷）。
- 已重新生成 GitHub Release notes（v0.1.18 / v0.1.19 / v0.1.21）并刷新台账内对应 release 的 changelog。
- `verify-remote.mjs` 版本说明检查覆盖小节内容（仍为 75 项 ALL PASS）。

## [0.1.21] - 2026-12-18

### Added
- **恢复「留言板」入口**：销售统计抽屉的「留言」指标卡、分渠道明细 GitHub 行的留言数、各商品运营表的留言数、商品详情抽屉顶部的「💬 留言板」按钮均可点击打开留言板。
- 留言板列出该商品（可按渠道筛选）的 GitHub issues / issue 评论 / Discussions 留言：文本、时间、数据来源说明，并带「查看原帖 →」跳转原链接。
- 新增接口 `GET /project-steward/api/comments?projectId=&channelId=&listingId=&limit=`；`ops.commentList` 支持 `channelId` 过滤（通过 listing 映射）。

## [0.1.20] - 2026-12-18

### Changed
- **「一键部署全市场」改为工作流（Pipeline run）**：每个项目创建 run（模板 `tpl-deploy-all`），按步骤执行：`readme-exists` → `changelog-nonempty` → `npm-publish` → `mirror-verify` → `github-push` → `github-release` → `market-pr(ensure)`；步骤状态与证据可在详情抽屉「发布记录（工作流）」查看。
- 发布步骤为非阻塞：个别渠道失败不会阻止其他渠道与 release/listing 生成；失败与检查告警写入部署结果和事件。
- run 完成由管线自动创建/复用 release（含版本更新说明），并按证据自动创建/迁移 listing；完成后刷新运营数据。
- 管线 `_maybeComplete`：允许非阻塞失败步骤后完成；同版本复用已有 release 并刷新 changelog。
- 模板步骤新增 `mode:'ensure'`：DSH 市场已收录 → 确认；收录 PR 审核中 → submitted；都没有才走 market-pr。
- `verify-remote.mjs` 新增工作流检查（共 75 项 ALL PASS）。

## [0.1.19] - 2026-12-18

### Added
- **一键部署全市场包含「版本更新说明」**：`deployAll` 部署每个项目时自动从 `CHANGELOG.md` 提取该版本的完整更新说明（新增 `src/changelog.js`，修复旧实现 `indexOf(version)` 截断 `## [` 标题的问题）；缺失时用本地 git 最近 8 条提交自动生成；写入 release 记录、随部署结果返回，并作为 **GitHub Release** 的 release notes 同步（`github-release` 动作纳入一键部署）。
- 详情抽屉新增「版本更新说明」区块：列出最近 6 个版本的 changelog；一键部署结果逐项目附版本说明摘要。
- GitHub Release 改为统一走 API（本地与远程源码一致，带版本说明；已存在则跳过）。
- `verify-remote.mjs` 新增版本说明提取检查（共 74 项 ALL PASS）。

## [0.1.18] - 2026-12-18

### Changed
- **下载合计 = 各渠道「下载」列之和**：DSH市场 作为独立渠道统计，采集器将其官方市场统计快照写入 `downloads` 并计入合计（管家 1,176 + 87 + 1,247 = **2,510**）。
- **销售统计表回到简洁统一 6 列**：渠道 / 下载 / 昨日 / 浏览 / 克隆 / 留言；去掉上一版的「市场统计」列及其多行小字，底部说明精简；不提供的指标仍显示「—」；渠道顺序固定。
- 说明：DSH市场 的下载数是官方市场（awesome-dsh-plugin.com）的统计快照，官方尚未探测到（看板 / 图纸库）时显示 0。

## [0.1.17] - 2026-12-18

### Fixed
- **「昨日」显示 0**：npm 下载数据约有 1 天延迟，原实现取区间最后一天（未出数 = 0）。改为取 npm 官方 `downloads/point/last-day` 报告日（如 管家 13 / 看板 35 / 图纸库 304），并记录报告日时间。
- **DSH 市场「市场统计」口径说清**：官方市场的 `downloads` 实为官方自己的 npm + npmmirror 总量快照；采集器现在同时保存 `downloadsNpm / downloadsNpmmirror / downloadsCheckedAt / downloadsStart / downloadsEnd`，界面显示「npm X + 镜像 Y」「快照 MM-DD」，可解释与本站合计的少量差异。
- **分渠道明细统一表达**：固定渠道顺序（npm → npmmirror → GitHub → DSH市场）；渠道不提供的指标一律显示「—」而非 0（npm 的浏览/克隆/留言、GitHub 的下载、镜像/市场的昨日等）；底部说明重写。

## [0.1.16] - 2026-12-18

### Changed
- **合并顶部重复功能**：去掉独立的「🔌 从发布渠道导入」「纳管本地项目」按钮与弹窗，统一进「🚀 一键部署全市场」弹窗（第 1 步扫描本地目录 + 远程账号 npm/GitHub → 第 2 步勾选候选/已纳管项目）；弹窗底部新增「仅纳管/导入所选」，保留只登记不部署的用法。
- 「⟳ 刷新运营数据」不再排除 DSH市场 渠道，手动刷新会一并更新市场侧统计。

## [0.1.15] - 2026-12-18

### Changed
- **一键部署全市场合并「扫描」为第 1 步**：弹窗打开自动扫描本地目录（默认 `E:\`，多个逗号分隔，可改并记住上次）和远程账号（npm/GitHub，默认 `chendb888`）；结果分「本地代码候选 / 远程仓库候选 / 已纳管项目」三组勾选。
- 第 2 步勾选后一键完成：未纳管的本地候选自动登记、远程仓库候选自动导入（渠道导入）、已纳管项目直接用现有记录，然后对全部选中项目执行全渠道部署并刷新数据。
- `channel-import.scan` 支持传入 `roots` 用于远程候选与本地源码匹配。

## [0.1.14] - 2026-12-18

### Added
- **一键部署全市场支持选择项目**：顶部「🚀 一键部署全市场」改为弹窗选择（勾选/全选/清空，显示各项目版本与渠道数），只部署选中的项目；`steward_deploy_all` 工具与 `/api/deploy-all` 均支持 `projectIds`。

### Changed
- **销售统计 UI 重做**：详情抽屉加宽至 620px；四项指标改为卡片式；分渠道明细数字右对齐 + 等宽数字 + 渠道色标 + 斑马纹；「市场统计」只对 DSH 市场显示（数值或 —）；说明文案缩短；「各商品运营情况」标题改为「销售统计（各商品运营情况）」并增加排名、右对齐数字。
- `verify-remote.mjs` 新增 projectIds 选中检查（共 73 项 ALL PASS）。

## [0.1.13] - 2026-12-18

### Fixed
- **下载重复计算**：DSH 市场通过 npm 安装，市场侧安装量已包含在 npm 下载中。`plugin-market` 采集器不再把市场侧数字写进 `downloads`（只进 `marketDownloads`），也去掉 0.1.12 的 npm 回填；「下载合计」只等于各渠道「下载」列之和，不再出现 npm 与 DSH市场 两个相同数字。
- **分渠道明细新增「市场统计」列**：显示 DSH 官方市场自己的安装量快照（不参与合计）；未探测到时显示 0 / —。
- **一键部署全市场远程源码识别**：`effProject` 快照替换 rootPath 后补 `sourceMode: 'remote'`，修复 GitHub URL 项目（无 `sourceMode` 字段的旧数据）在 deployAll/流水线中被误当本地目录的问题；部署版本兜底支持本地未发 npm 的 package.json 版本。
- DSH 市场收录审核中（submitted/reviewing）的 listing 也参与市场侧采集；`_marketEvidence` 查找开放 PR 时带 GitHub 凭据（避免匿名 API 限流导致重复开 PR）。

### Tests
- `verify-remote.mjs` 更新 DSH 市场断言（不重复计入）+ deployAll 端到端检查，共 72 项 ALL PASS。

## [0.1.12] - 2026-12-18

### Added
- **一键部署全市场**：新增 `steward_deploy_all` 工具 + `POST /project-steward/api/deploy-all` 路由 + 店铺顶部「🚀 一键部署全市场」按钮。对全部项目（或指定 projectId）按最新版本，在所有 active 渠道（npm / npmmirror / GitHub / DSH 市场）完成部署与上架：缺的发布动作自动执行、已上架的自动建/迁移 listing、DSH 市场已有条目直接确认、收录 PR 审核中标记 submitted、最后刷新运营数据。
- **DSH 市场数据回填**：官方市场暂未出数（条目未做 npm 映射 / 收录 PR 审核中）时，按官方市场探针同一口径回填 npm 近 30 天下载，DSH市场渠道列不再恒为 0（看板 0.6.15 补 repository、图纸库 PR #24071 合并后官方数据到位即自动切换）。
- npm-publish 安全加固：本地源检查 `package.json` 版本与目标版本一致、拒绝发布 `@local/...` 开发名；已存在版本对本地/远程都跳过重复发布。

### Tests
- `verify-remote.mjs` 新增 DSH市场回填与 deployAll 端到端检查（共 72 项 ALL PASS）。

## [0.1.11] - 2026-12-18

### Fixed
- **DSH 市场数据计入统计**：`plugin-market` 采集器把官方市场（awesome-dsh-plugin.com/plugins.json）的下载量写入 `downloads`（同时保留 `marketDownloads`），DSH市场渠道行的「下载」列不再恒为 0，「下载合计」= 各渠道下载列之和。
- 客户端明细同步调整：去掉与合计不一致的独立「市场侧统计」行，改为口径说明（DSH市场为官方市场安装量快照，与 npm 时段可能不同、存在重叠）。
- `verify-remote.mjs` 新增 DSH市场采集器检查（共 66 项 ALL PASS）。

## [0.1.10] - 2026-12-18

### Fixed
- **「下载合计」与「分渠道明细」不再对不上**：分渠道明细表不再显示「市场下载」列（原来同表里既有下载列又有市场下载列，容易误读为合计应包含市场数）；改为表下一行单独显示「DSH 市场侧统计：X 次下载（不计入合计）」。现在「下载合计」严格等于下表「下载」列之和。

## [0.1.9] - 2026-12-18

### Fixed
- **分渠道明细显示渠道 ID**：改用渠道表真实名称（npm / GitHub / DSH市场 / npmmirror），不再显示 `ch-mxt4vd76…` 这类内部 ID。
- **下载口径说明**：明细头部改为「下载合计」，并补充说明——下载合计 = 各渠道下载（npm 含命令安装 + npmmirror 镜像）；「市场下载」是 DSH 市场侧独立快照，不计入合计；浏览/克隆/留言来自 GitHub（留言 = issues + issue 评论 + Discussions）。

### Tests
- `verify-remote.mjs` 65 项 ALL PASS（本次为纯客户端展示修复）。

## [0.1.8] - 2026-12-18

### Fixed
- **npmmirror 下载量采集**：改用 `registry.npmmirror.com/downloads/point/last-month/<pkg>`（此前读 registry 包元数据的 `downloads` 字段，恒为 0）。
- **采集包名/仓库推导**：从项目 `remote`/`rootPath` 与上架 `platformUrl` 解析 npm 包名 / GitHub 仓库（项目改名或备注没有包名时不再漏采）；市场采集在包名为空时不再误匹配第一个条目。
- **留言事件去重**：采集器除进程内 `_seen` 外再对比已落库 comment 事件，重启后不会重复追加同一留言。

### Added
- 宿主启动后 5 秒自动补采一次运营数据（新上架商品无需等下一个 60min 周期）。

### Tests
- `verify-remote.mjs` 新增 deriveMeta 与 npmmirror downloads API 检查（共 65 项 ALL PASS）。

## [0.1.7] - 2026-12-18

### Fixed
- **跨渠道重复登记**：`steward_register` 与「从发布渠道导入」新增跨渠道身份去重（GitHub owner/repo、npm 包名/scope、本地目录名）；同一插件不会因 npm URL / GitHub URL / 本地克隆被登记成多个项目（此前的 @chendb888/dsh-project-steward 双条目、以及多次渠道扫描产生的 research 重复项由此而来）。
- **仪表盘「各商品运营情况」**：只列出有上架记录或有运营数据的商品，不再把零数据的研究仓库列为商品。

### Tests
- `verify-remote.mjs` 新增 4 项跨渠道身份去重检查（共 62 项 ALL PASS）。

## [0.1.6] - 2026-12-18

### Added
- **npm 源远程-only 项目**：`rootPath` 可为 `https://www.npmjs.com/package/<name>`（含 scoped、`/v/<version>`）或 `https://registry.npmjs.org/<name>` URL；发布流水线自动下载 npm tarball 源码快照（缺省取 `dist-tags.latest`，可用 `remoteRef`/URL 指定版本），无需本地克隆。
- **远程模式真实发布**：auto-publish 步骤不再跳过——`npm-publish` 在快照执行真实 `npm publish`（同版本已存在则跳过；远程快照加 `--ignore-scripts`）；`mirror-verify` 真实校验 npmmirror 已同步；`github-release` 通过 GitHub API 创建 Release；`market-pr` 自动向 awesome-dsh-plugin 提交/更新条目 PR；`github-push` 对远程 GitHub 源视为已在 GitHub（skipped+published）。
- **一键上架（listing 自动迁移）**：run 完成后按 auto-publish 结果自动创建上架记录并迁移 `submitted → listed`（市场 PR 停在 submitted 等审核）；材料自动补齐（README/CHANGELOG/LICENSE/icon/description 等），缺必需材料保持 draft 并记事件。
- 新增 `steward_release_auto` 工具：一键发起 run 并顺序执行全部步骤（遇阻断/manual 步骤停下）。
- `steward_release_start` 新增 `dryRun` / `allowRegression` / `reason` 参数；远程项目缺省版本取快照 `package.json` 版本。

### Fixed
- **包名硬编码修复（issue #1）**：`cordis.patch.yml` 与 `client.js` 由 `@local/dsh-project-steward` 改为 `@chendb888/dsh-project-steward`，npm 安装后即可加载。
- 宿主入口透传 `dryRun` 配置（此前 `config.dryRun` 不生效，管线固定 dry-run）。

### Changed
- 远程模式仅跳过 `cli`（build/test）与 `git-clean`/`artifact-exists` 等依赖本地工作区的步骤；检查与发布步骤照常执行。
- `verify-remote.mjs` 扩充至 58 项检查（npm 源快照、远程 dry-run/真实发布、自动上架、模板、材料自动补齐等）。

## [0.1.5] - 2026-12-18

### Added
- **远程-only 项目支持**：rootPath 为 GitHub URL（https://github.com/owner/repo）的项目无需本地克隆——发布流程对远程仓库做快照（package.json/README/CHANGELOG/locale/icon/src）并执行 version-consistency/changelog/readme/secrets 检查；git-clean/build/test/npm-publish/mirror-verify/github-push/market-pr 自动标记 skipped。
- 新增 `scripts/verify-remote.mjs` 端到端验证脚本（29 检查项）：远程 URL 解析/快照缓存/步骤跳过/检查器执行/豁免链路/阶段流转/非法 URL 拒绝。
- 新增 `.gitignore`（node_modules/、package-lock.json），保证本地开发目录通过 git-clean 硬门禁。

### Changed
- verify-remote.mjs 版本常青化：版本号改从快照 package.json 动态读取，run 终态按远程文档是否已含当前版本条件化（含则直接完成，不含则走豁免链路），不再硬编码版本号。

### Notes
- npm 版本线自 0.1.4 继续：下方 [0.3.3] 条目为台账占位补记（未在 npm 发布过）；本次 0.1.5 为 npm 实际发布版本，完成版本线同步。

## [0.3.3] - 2026-12-17

- 补记：npm 已发布版本为 0.3.3；本仓库源码基线为 0.1.4，版本线待同步。此条目用于台账登记与上架记录，无新增源码变更。

## [0.1.4] - 2026-12-04

### Added
- **留言采集功能**：GitHub 适配器拉取 issue（排除 PR）+ issue 评论 + Discussions 讨论，计入「留言」指标并映射到对应项目；新留言触发紧急提醒。
- 两个插件仓库已开启 GitHub Discussions，并建立欢迎讨论区。

### Fixed
- 多项目留言映射：按留言所属上架记录归到正确项目（原误用首个项目）。

### Tests
- 新增 3 个 UT-15 测试（适配器采集/讨论计入/多项目映射），全套 63 通过；真实 GitHub API 端到端验证。

## [0.1.3] - 2026-11-28

### Fixed
- **运营采集漏采修复**：移除违反数值 schema 的字符串字段，npm 渠道自动采集恢复（此前漏采两天）。
- **顶部卡片与分项数据同源**：卡片直接由 perProject 汇总，杜绝"上面 0、下面有数"的对不上。

### Added
- **各商品运营列表 + 点击详情**：一行一个商品（按下载排序），点击滑出详情抽屉看总量 + 分渠道明细。
- **分项运营数据**：perProject.channels 每渠道最新快照（下载/昨日/浏览/克隆/留言/star/fork）。
- **页面防缓存拦截器**：tapIndex 注入 fetch no-store，破解浏览器一年 immutable 缓存致界面陈旧。

### Changed
- 下载口径=安装量（npm install / dsh plugin add 命令行均计）；浏览=GitHub 真实页面浏览；克隆独立统计。

## [0.1.0] - 2026-11-23

### Added
- **百货分区货架**：按项目类型分区域 + 区域内按上架状态分货架；商品卡片 ⬇下载 👁浏览 💬留言 💰收入；分类切换（类型/渠道/状态）。
- **店铺概况**：在售商品（唯一项目数）/总下载/总浏览/新留言/累计收入数据卡 + 待处理异常 + 商品分类。
- **常驻「店铺」页签**：conversation.view 注册，同看板插件常驻机制。
- **从发布渠道导入**：扫描 npm maintainer / GitHub 账号发现已上架商品，勾选导入为纳管项目 + listed 上架记录。
- **全自动发布流水线**：6 类模板（dsh-plugin/game/business-system/web-app/engine/host）；守卫链 + 阻断传播 + 豁免；自动 bump patch；auto-publish（npm/镜像/GitHub/市场PR/itch/docker）。
- **发布说明硬门禁**：readme-exists + changelog-nonempty 检查，缺 README/CHANGELOG 阻断发布。
- **定时运营采集**：60min 调度 + 退避 + stale；npm 下载 / GitHub traffic 浏览/克隆 独立口径；留言/付款增量事件 + 紧急推送。
- **市场竞品情报**：竞品发现 + 功能逐项对比矩阵 + 多维雷达图（真实文档质量/功能广度）+ 多因子市场空白研判（实搜 npm/GitHub 供给/需求/竞争）。
- **全项目文档标准**：doc_check/doc_scaffold/doc_complete/maintenance_report + **doc_update_image**（逐版本更新位置标注图 SVG→PNG 推 GitHub）。
- **渠道 CRUD**：增删改查 + 候选库导入（内容类排除）+ 软删除守卫。
- **生产实例保护**：readOnly 渠道零写操作（ILLEGAL_ON_PROTECTED）。
- **journal 审计**：append-only 事实源 + 原子写 + 损坏重放重建 + 凭据脱敏。

### 更新位置
![0.1.0 更新位置](https://raw.githubusercontent.com/chendb888/dsh-project-steward/main/docs/images/update-0.1.0.png)

① 店铺导航 + 从发布渠道导入；② 分区货架商品卡（四数字）；③ 市场情报竞品对比。红虚线框 = 核心界面区域。

---

## 维护说明（Maintenance）

### 版本发布流程
1. `node --test`（59 绿）。
2. 更新 CHANGELOG + README 版本更新说明 + 生成版本更新位置图（`steward_doc_update_image`）。
3. bump `package.json` version（SemVer）。
4. staging 公开包 `@chendb888/dsh-project-steward`（去 private），`npm pack --dry-run` 核对文件（须含 README/CHANGELOG/locale/icon/src/index/client）。
5. `npm publish --registry=https://registry.npmjs.org --access public`。
6. 推 GitHub + 更新官方市场条目（awesome-dsh-plugin，PR 合并即上架）。
7. 核实 npm readme 非空、镜像同步、市场条目完整。

### 上架材料硬门禁
README + CHANGELOG + locale(en/zh) + icon 必备，缺失不得发布。

### 数据与安全
- 台账本地落盘 `data/`（JSON + journal.jsonl append-only，可重放重建）。
- 凭据只存引用，不落明文；G3/G4 动作需显式确认；readOnly 生产实例零写操作。
- 投影/工具依赖字段须为数组（防御规范化）。

## 许可

MIT
