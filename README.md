# Project Steward · 项目管家

![项目管家封面](https://raw.githubusercontent.com/chendb888/dsh-project-steward/main/docs/images/cover.png)

> **Project Steward · 项目管家** — a DSH plugin that manages the release, listing and operations of all your software projects like a department store: categorized shelf board, one-click release workflow, version management with cross-version rollback, scheduled analytics collection, competitor intelligence and per-project documentation standards.

> 像经营百货商店一样管理你全部**软件项目**的发布、上架与运营。一个 DSH 插件：分区货架看板 + 全自动发布 + 版本管理与回滚 + 定时运营采集 + 市场竞品情报 + 全项目文档标准。

## AI 卡片（AI Usage Card） · Project Steward · 项目管家

> 给 AI 阅读的功能与用法说明（类似项目 /help）。当用户问「Project Steward · 项目管家 怎么用 / 不会用 / 有哪些功能」时，AI 先读本卡片，再按下面步骤教用户。

- 项目：Project Steward · 项目管家
- 源码：https://github.com/chendb888/dsh-project-steward
- 适用版本：v0.2.28

### 功能清单（全部功能）

- **分区货架**：按项目类型分区、按上架状态上架展示，商品显示下载/浏览/克隆/留言。
- **一键部署全市场工作流**：扫描本地代码与远程仓库（npm / GitHub）→ 勾选项目 → 自动纳管/导入并发布到 npm、npmmirror、GitHub、DSH 市场、**魔搭社区（ModelScope，每个项目一个数据集仓库，默认 `<owner>/<仓库名>`）**；发布前门禁校验版本说明、README/CHANGELOG 与 AI 卡片；每次一键上架含**必需步骤「项目介绍（project-intro）」**（manual，blocking）：由 AI 按 SKILL **steward-project-intro** 在项目的各个市场和仓库写好项目介绍——GitHub 仓库 About description（+ ai-card topic）、魔搭数据集简介、npm/npmmirror README 等都必须含 AI 介绍卡（AI Usage Card）；完成后回填 `steward_release_manual`，未回填不生成 release/listing。SKILL 文件随包发布：`skills/steward-project-intro/SKILL.md`（安装到 `~/.dsh-home/skills/steward-project-intro/SKILL.md`）。
- **版本管理与回滚**：查看全部版本与更新说明，任意非当前版本可回滚（npm latest / GitHub Latest Release / npmmirror 跟随 / DSH 市场跟随）；可编辑、补全版本说明。
- **AI 卡片（功能说明）**：每个上架项目的 README 必须包含本卡片（功能 + 用法 + 版本），AI 可用 `steward_ai_card` 读取并帮助用户使用。
- **运营数据采集**：npm/npmmirror 下载、GitHub 浏览/克隆/留言、DSH 市场统计、**魔搭（ModelScope）数据集下载量与点赞**；定时采集 + 手动刷新。
- **销售统计与留言板**：下载合计 = npm + npmmirror + 魔搭（DSH市场是官方市场对同一份下载的快照参考，单独展示、不重复计入合计）；分渠道明细（各渠道「昨日」；魔搭只提供累计口径，昨日显示「—」）；最近 7 天每日数据与增长曲线（可切换下载合计 / npm / npmmirror / 魔搭 / 浏览 / 克隆，累计曲线与环比；魔搭每日新增按相邻两日累计快照差值计算）；点留言数看 GitHub issues/评论/Discussions 留言板并跳转原帖。
- **市场情报**：DSH 插件周榜、竞品扫描对比（多维雷达图 + 功能矩阵，竞品来源 npm + GitHub + 魔搭三源合并）、**市场机会雷达**（需求热度 0–100 = GitHub 前 5 ★合计 + npm 月下载 + 魔搭下载；竞争强度 0–100 = 头部第 1 名 ★；机会分 = 需求 ×（1 − 竞争/100）；无数据标「—/数据不足」）。
- **个人网站维护**：SSL 到期监控与续期提醒、作品展示同步。

### 如何使用

1. 安装：`dsh plugin --profile web add @chendb888/dsh-project-steward`（或在 DSH 插件市场搜索「项目管家」安装）
2. 打开入口：对话会话中的「店铺」页签 / 输入框停靠条；也可直接对 AI 说「打开项目管家」
3. 常用操作：`steward_deploy_all` 一键部署全市场（npm / npmmirror / 魔搭 / GitHub / DSH 市场）；`steward_collect` 手动采集运营数据；`steward_store_summary` 查看全店经营汇总；`steward_versions` 查看版本与回滚

### 不会用怎么办（给 AI 的指引）

- 用户说「不会用 / 怎么开始 / 有什么功能」：按上面「功能清单」逐条说明，再按「如何使用」给出步骤与一个最小示例。
- 用户问细节/报错：先读仓库 README / 说明文件确认后再回答；先确认版本是否为 v0.2.28。

## 0.2.6 更新说明

- 新增 **AI 卡片（功能说明）**：项目介绍 README 必须包含「AI 卡片」章节（全部功能 + 如何使用 + 当前版本号），供 AI 读取并帮助用户使用（类似 /help）。发布前门禁 `ai-card` 检查：缺失/过短/未含当前版本/缺功能或用法的说明都会阻断发布。
- 新增左侧「🧠 AI 卡片」页：选择项目查看/生成模板/维护 AI 卡片；新增工具 `steward_ai_card`（AI 在用户说「不会用」时读取）与 `steward_set_ai_card`。

## 0.2.7 更新说明

- 修复 DSH 市场采集偶发失败把下载量写成 0、导致「下载合计」少一半的问题：抓取重试 3 次 + 使用过期缓存 + 抓取失败/条目缺失时跳过写入（不再用 0 覆盖已有数据）。

## 0.2.8 更新说明

- AI 卡片融入版本管理：不再有单独的「AI 卡片」页面，版本管理页顶部直接展示 AI 卡片与就绪状态，可「检查 / 展开全部」查看。
- AI 卡片由发布工作流自动生成/更新（AI 完成），用户只需要看到和检查；缺失或未含当前版本时发布会自动补上 AI 卡片。

## 0.2.9 更新说明

- 所有渠道「昨日」统计补全：npm、npmmirror、DSH市场均有昨日下载；GitHub 显示昨日浏览/克隆。npmmirror 使用 last-day 接口；DSH市场昨日 = npm 昨日 + npmmirror 昨日（官方市场同口径）。

## 0.2.10 更新说明

- 修复 npm / npmmirror「昨日」瞬时 0 被覆盖成 0 的问题（范围接口同日值校正 + 重试）；DSH市场昨日统一由 npm 昨日 + npmmirror 昨日同口径推导，昨日合计与下载合计同口径。

## 0.2.11 更新说明

- 统计位置缺失值不再显示「—」，统一显示 0（渠道不提供的指标显示 0）。

## 0.2.12 更新说明

- 分渠道明细「昨日」列统一为单个数字（GitHub 行不再显示「浏览 0 / 克隆 0」双行），所有渠道格式一致；GitHub 昨日浏览/克隆改在悬停提示里查看。

## 0.2.13 更新说明

- 新增「最近 7 天数据与增长曲线」：每日下载（npm / npmmirror / DSH市场）、浏览/克隆/留言明细与 7 天合计；可切换指标与累计曲线、查看环比增长；支持按项目查看。

## 0.2.14 更新说明

- 增长曲线环比文案上限：涨幅 >999% 显示 `>+999%`，跌幅 >99% 显示 `<-99%`（新项目前期基数小，避免夸张百分比）。

## 0.2.15 更新说明

- 修复店铺页面白屏：近 7 天曲线面板表头引用了未定义变量（改为内联表头）；新增 TrendPanel 渲染测试。

## 0.2.16 更新说明

- 近 7 天面板比例更协调：曲线图限宽 680px、高度更紧凑，汇总卡片缩小字号；「较前 7 天」改用绝对增量而不是夸张百分比。

## 0.2.17 更新说明

- 修复下载合计重复计算：DSH市场 = npm + npmmirror 的官方市场快照，仅作参考展示，不再计入下载合计 / 昨日合计 / 近 7 天下载合计（合计 = npm + npmmirror）。

## 0.2.5 更新说明

- 统一项目命名格式为「**English Name · 中文名**」（英文在前、中文在后）：Project Steward · 项目管家、Project Board · 项目白盒看板、Application Blueprint Library · 应用图纸库。
- 项目管家自身 README 标题、包描述、meta 标题/说明改为英文在前中文在后；看板与图纸库同步改为同一双语格式（各发新版本）。

## 0.2.4 更新说明

- 版本管理卡片改为竖向列表（可滚动，项目再多也不会横向挤压）；点击任一项目直接进入该项目的版本管理。
- 项目全部改为**中英文双语名称**（中英文用户都能搜索到）：项目管家 · Project Steward、@chendb888/dsh-project-board · 项目白盒看板、dsh-application-blueprint-library · 应用图纸库；项目说明附中英文关键词。
- 顶部搜索框可用：在商品货架页按中英文名称 / 说明 / 标签搜索项目（实时过滤）。

## 0.2.3 更新说明

- 版本说明成为**发布前门禁**：一键部署时 release-notes / README / CHANGELOG 校验不通过会阻断发布（npm/GitHub/市场都不会发）；找不到可生成的说明时需先手写 CHANGELOG/README 或在版本管理编辑说明。

## 0.2.2 更新说明

- 版本管理每个版本新增「✏️ 编辑说明」按钮，可手动编辑并保存该版本更新说明（写入台账）。

## 0.2.1 更新说明

- 版本管理对缺少更新说明的版本显示警告与「✨ 自动补全说明」按钮：从 GitHub Release notes 或相邻版本间的 git/GitHub 提交记录生成并写入台账；找不到依据时写入占位提示手动补充，不编造。

## 0.2.0 更新说明

- 新增 **版本管理（跨版本回滚）**：侧边栏「🧬 版本管理」页面列出每个项目的各版本（版本号、日期、更新说明、当前版本 / npm 最新徽标），可切换最近 5 / 10 / 全部版本；任意非当前版本可「回滚到此版本」——npm dist-tag latest / npmmirror 跟随 / GitHub Latest Release / DSH市场跟随 npm；不删除历史版本。仪表盘与商品详情抽屉均有入口。

## 0.1.27 更新说明

- 修复 npm 下载统计滚动更新期间短暂返回 0 时把当天指标覆盖成 0 的问题（重试 + 全 0 不写入）。

## 0.1.26 更新说明

- 修复竞品发现把自己的项目（旧名 / npm 包名）当成竞品的问题；重新生成三个项目的竞品报告。

## 0.1.25 更新说明

- 一键部署工作流新增第一步 **release-notes**：没有版本更新说明时自动生成（复用 CHANGELOG 小节或从 git/GitHub 提交汇总）并写入 CHANGELOG.md / README.md（本地自动 commit 待推送，远程走 GitHub API），再作为 release 说明与 GitHub Release notes。

## 0.1.24 更新说明

- 修复 Windows 下工作流 `npm-publish` 失败（npm.cmd 需要 shell:true）；一键部署工作流现在能在 Windows 真正发布 npm。

## 0.1.23 更新说明

- 修复远程源码项目（GitHub / npm URL）竞品扫描缺少多维对比雷达图的问题：从源码快照读取 README 生成 featureComparison（含雷达图与功能矩阵）。

## 0.1.22 更新说明

- 修复版本更新说明提取截断问题：GitHub Release notes / 台账 release.changelog 现包含完整 `### Added / ### Fixed` 小节内容。

## 0.1.21 更新说明

- 恢复留言板：点销售统计里的「留言」指标卡 / GitHub 行的留言数 / 商品详情顶部「💬 留言板」，可查看该项目的留言（GitHub issues + 评论 + Discussions），支持按渠道筛选与「查看原帖 →」跳转。

## 0.1.20 更新说明

- 「一键部署全市场」现在是一个**工作流**：每个项目生成一条 run（读 README/CHANGELOG 版本说明校验 → npm 发布 → 镜像核验 → GitHub 推送 → GitHub Release → DSH 市场收录确认/提交），步骤与证据在「发布记录（工作流）」可见；完成后自动建 release 与上架记录并刷新数据。

## 0.1.19 更新说明

- 一键部署全市场自动带上**版本更新说明**：从 CHANGELOG.md 提取当前版本整节 → 写入 release 记录 → 同步为 GitHub Release notes；缺失时用 git 最近提交自动生成。
- 详情抽屉新增「版本更新说明」区块；部署结果附版本说明摘要。

## 0.1.18 更新说明

- 下载合计按各渠道「下载」列求和（含 DSH市场 官方市场统计）：管家 = npm 1,176 + npmmirror 87 + DSH市场 1,247 = 2,510。
- 销售统计表简化为 6 列（渠道 / 下载 / 昨日 / 浏览 / 克隆 / 留言），去掉多行小字的「市场统计」展示；不提供的指标显示「—」。

## 0.1.17 更新说明

- 「昨日」改取 npm 官方最新报告日（修复显示 0）；DSH 市场「市场统计」显示官方快照构成（npm + 镜像）与快照日期；分渠道明细固定顺序、无此指标的单元格统一显示「—」。

## 0.1.16 更新说明

- 顶部功能合并：本地纳管 / 远程渠道导入 / 一键部署全市场 统一进「🚀 一键部署全市场」三步弹窗（扫描 → 勾选 → 仅纳管或一键部署）；顶部只保留「一键部署全市场」与「刷新运营数据」。
- 刷新运营数据包含 DSH市场 采集。

## 0.1.15 更新说明

- 一键部署全市场合并**扫描（第 1 步）**：自动扫描本地目录 + 远程账号（npm/GitHub）的候选项目，勾选后一键纳管/导入并部署到全部渠道。

## 0.1.14 更新说明

- 一键部署全市场支持**选择项目**：弹窗勾选（全选/清空）后只部署选中项目；`steward_deploy_all` 支持 `projectIds`。
- 销售统计 UI 重做：详情抽屉加宽、指标卡片化、分渠道明细右对齐数字 + 渠道色标 + 斑马纹、市场统计仅对 DSH 市场显示、说明文案精简。

## 0.1.13 更新说明

- 修复 DSH 市场与 npm 下载重复计算：市场侧数字只显示在「市场统计」列，不参与「下载合计」。
- 修复远程源码（GitHub/npm URL）在快照模式下的识别，一键部署全市场对本地 / GitHub / npm 三种来源一致可用；本地未发 npm 时版本兜底取 `package.json`。
- 审核中的市场收录也参与市场侧采集；查开放 PR 带 GitHub 凭据避免重复开 PR。

## 0.1.12 更新说明

- 新增**一键部署全市场**：`steward_deploy_all` 工具 / 店铺顶部「🚀 一键部署全市场」按钮，把全部项目在所有 active 渠道（npm / npmmirror / GitHub / DSH 市场）部署上架并刷新运营数据。
- DSH 市场官方未出数时按同源 npm 近 30 天下载回填，DSH市场列不再恒 0。
- npm-publish 防呆：拒绝 `@local/...` 开发名与版本不一致的发布。
- `verify-remote.mjs` 验证扩充至 72 项检查。

## 0.1.11 更新说明

- DSH 官方插件市场的下载量计入 DSH市场渠道的「下载」（同时保留市场侧字段）；DSH市场 = npm + npmmirror，只是参考快照，不计入下载合计（下载合计 = npm + npmmirror）。
- 明细口径说明更新；`verify-remote.mjs` 验证扩充至 66 项检查。

## 0.1.10 更新说明

- 分渠道明细不再显示「市场下载」列，市场侧统计单独一行显示且不计入合计；「下载合计」严格等于明细表「下载」列之和。

## 0.1.9 更新说明

- 修复「分渠道明细」把渠道显示成内部 ID 的问题（改为显示 npm / GitHub / DSH市场 / npmmirror）。
- 明确下载口径：「下载合计」= 各渠道下载（npm 含命令行安装 + npmmirror 镜像）；「市场下载」是 DSH 市场侧独立统计快照，不计入合计；浏览/克隆/留言来自 GitHub（留言 = issues + issue 评论 + Discussions）。

## 0.1.8 更新说明

- 修复 npmmirror 下载量恒为 0（改用 downloads API）与采集包名/仓库推导（支持 npm/GitHub URL 与上架链接）。
- 修复重启后留言重复入库；启动后 5 秒自动补采一次运营数据。
- `verify-remote.mjs` 验证扩充至 65 项检查。

## 0.1.7 更新说明

- 修复跨渠道重复登记：GitHub 源、npm 源、本地克隆会被识别为同一项目，不再重复出现在货架。
- 仪表盘「各商品运营情况」只显示有上架记录或有运营数据的商品。
- `verify-remote.mjs` 验证扩充至 62 项检查。

## 0.1.6 更新说明

- **一键上架（远程-only）**：不需要本地代码——项目源码在 GitHub 仓库或 npm 包上即可登记并跑完整发布上架流水线：
  `steward_register`（`rootPath` 传 GitHub 仓库 URL 或 `https://www.npmjs.com/package/<name>`）→ `steward_release_auto`（一键执行全部步骤）。
- 远程模式真实发布：`npm-publish`（快照内真实发布，同版本已存在自动跳过）、`mirror-verify`（npmmirror 真实校验）、`github-release`（GitHub Release）、`market-pr`（awesome-dsh-plugin 条目 PR）、`github-push`（GitHub 源视为已在 GitHub）。
- 发布完成后自动创建/迁移上架记录（listing）：发布成功的渠道自动 `submitted → listed`，市场 PR 停在「审核中」；必需材料自动补齐，缺失则保持 draft 并记录事件。
- 修复 issue #1：`@local/dsh-project-steward` 硬编码改为 `@chendb888/dsh-project-steward`，npm 安装即可加载；宿主 `dryRun` 配置透传。
- `verify-remote.mjs` 验证扩充至 58 项检查。

## 0.1.5 更新说明

- **远程-only 项目支持**：可直接用 GitHub URL（https://github.com/owner/repo）登记项目，无需本地克隆；发布流程快照远程仓库文档与源码并执行 version-consistency/changelog/readme/secrets 检查，本地步骤（git-clean/build/test/npm-publish 等）自动跳过。
- 新增 `scripts/verify-remote.mjs` 端到端验证脚本（29 检查项，版本常青化，随仓库版本自动适配）。
- 新增 `.gitignore`；npm 版本线自 0.1.4 继续（下方 0.3.3 为台账占位补记，未在 npm 发布）。

## 0.3.3 更新说明

- 补记版本：npm 已发布 0.3.3；本仓库源码基线 0.1.4，版本线待同步。本条目用于台账登记与上架记录。

## 功能特性

- **🏬 百货分区货架**：按项目类型分区域（插件/游戏/应用/引擎工具/宿主），区域内按上架状态分货架（在售/审核中/待上架/已下架），商品卡片显示 ⬇下载 👁浏览 💬留言 💰收入。分类可切换（类型/渠道/状态）。
- **🔌 从发布渠道导入**：扫描 npm/GitHub 账号发现已上架商品，一键导入货架（不扫本地文件）；本地扫描纳管为可选辅助。
- **⚡ 全自动发布**：构建→测试→检查→自动 bump patch→发布→上架一条龙；失败阻断并通知；**发布说明硬门禁**（README+CHANGELOG 必备）。
- **📊 定时运营采集**：默认 60min 拉取各平台真实数据；下载量（npm）与浏览量（GitHub traffic）独立口径；新留言/付款事件提醒。
- **🔍 市场竞品情报**：按本项目功能逐项对比竞品 + 多维雷达图 + 真实多因子市场空白研判。
- **📝 全项目文档标准**：完整 CHANGELOG + README + 维护说明 + **逐版本更新位置标注图**（一键生成）。
- **🔒 生产实例保护**：readOnly 实例（如阿里云内测）严格只读，禁止写操作。

## 安装

```bash
dsh plugin --profile web add @chendb888/dsh-project-steward
```

或在 DSH 插件管理器安装 `@chendb888/dsh-project-steward`。

## 使用

1. 打开「店铺」视图页签（常驻，同看板插件机制）。
2. 「🔌 从发布渠道导入」扫描你的 npm/GitHub 已上架商品 → 勾选导入货架。
3. 「🛒 商品货架」查看分区货架；点商品看详情（上架渠道/发布记录/竞品研判）。
4. 「📊 市场情报」扫描对比竞品 + 市场空白。
5. 对话中可用 `steward_*` 工具：`steward_release_auto`（一键发布上架）、`steward_release_start`（发起全自动发布）、`steward_doc_update_image`（生成版本更新图）、`steward_market_compare`（竞品研判）等。

「店铺概况」显示在售商品和渠道上架记录数。npm 下载显示近 30 天总量及最近报告日下载量，包含命令行安装。GitHub 浏览和克隆使用 14 天流量窗口。总数和明细显示精确数值，汇总字段缺失时使用商品上架记录和渠道明细计算。项目管家的中文界面保留原文，避免浏览器翻译改写实时数据。

## 版本更新说明

### 0.2.27（2026-12-26）

- **「市场机会雷达」2.0**：修 GitHub 搜索未带 token 被限流（全 0 根因）；不再用 npm search total 当供给；新口径 需求热度（GitHub 前 5 ★合计，对数 0–100）/ 竞争强度（头部第 1 名 ★，0–100）/ 机会分 = 需求 ×（1 − 竞争/100）；数据缺失标「— / 数据不足」不装 0；npm 结果加相关性过滤；默认细分去掉 github/npm/dsh/看板 等垃圾 tag；UI 表格重写为 细分方向 · 需求热度 · 竞争强度 · 机会分 · 判定 · 依据与建议 +「怎么读」说明。

### 0.2.26（2026-12-25）

- **项目介绍 · AI 介绍卡 改为「工作流 + SKILL」驱动**（不写死程序）：撤销 0.2.25 的 project-intro 自动同步代码；`tpl-deploy-all` / `tpl-dsh-plugin` 的 `project-intro` 改为 blocking 的 **manual** 步骤（guide 指向 SKILL），AI 按 SKILL `steward-project-intro` 执行（GitHub About description + ai-card topic、魔搭数据集简介、npm/npmmirror README 核验），完成后 `steward_release_manual` 回填 passed；未回填不生成 release 与 listing。SKILL 随包发布：`skills/steward-project-intro/SKILL.md`。

### 0.2.25（2026-12-25）

- **一键上架新增必需步骤「项目介绍（project-intro）」**（blocking）：每次一键部署/更新，自动把「AI 介绍卡」摘要写进 GitHub 仓库介绍（About description，≤350 字符，含「AI 卡片（AI Usage Card）+ 功能 + 如何使用 + 当前版本」，并补 ai-card topic）与魔搭数据集简介；核验 README 的 AI 卡片含当前版本、npm / npmmirror README 含 AI 卡片；任一不通过 → 步骤失败并阻断发布。

### 0.2.20（2026-12-25）

- **魔搭全功能同步**：魔搭（ModelScope）现在在管家的每个功能里都与 npm / GitHub 同等对待——
  - 竞品分析：竞品发现新增魔搭数据集搜索（OpenAPI `/openapi/v1/datasets?search=`），与 npm、GitHub 三源合并去重；魔搭竞品的 downloads/likes 参与下载量与热度对比；自动排除自己的魔搭仓库（含同账号）。
  - 市场空白：供给统计 = npm + GitHub + 魔搭；需求/竞争代理加入魔搭 likes；证据含魔搭仓库；界面文案同步。
  - 渠道说明规则新增 `model-community`（README / description / LICENSE），核对与补齐支持魔搭（缺 LICENSE 自动补 MIT）。
  - 渠道扫描导入：按账号扫描魔搭数据集仓库并标记载管状态。
  - 竞品对比口径修正：热度 = GitHub stars + 魔搭 likes（同口径，不再用浏览数对 star）；npm 竞品无 star/download 时不按 0 拉低中位数；新增 `stars` 维度；功能矩阵首行填我的真实下载量；竞品表新增「来源」列。
- 新增 `verify-modelscope-features.mjs` 全功能验证（竞品发现三源 / 排除自身 / 热度口径 / 市场空白 / 渠道说明 / 渠道扫描）。

### 0.2.19（2026-12-25）

- **魔搭（ModelScope）全链路统计接入**：新增 `model-community` 采集适配器（公开 OpenAPI 数据集详情 `GET /openapi/v1/datasets/{owner}/{repo}`），定时采集魔搭仓库的累计下载量与点赞数，写入台账 `metrics`。
- **销售统计口径同步**：下载合计 = npm + npmmirror + 魔搭（DSH市场仍作为同口径参考快照，不重复计入）；分渠道明细新增魔搭行（顺序 npm → npmmirror → 魔搭 → GitHub → DSH市场）；`/api/projects` 与网站作品展示的下载合计同步改为不重复计入 DSH 市场快照。
- **近 7 天趋势**：新增「魔搭」指标（每日新增 = 相邻两日累计快照差值，采集间隔自动向前填充；无观测不臆造增量），表格新增魔搭列；`summary` 新增 `modelscope` 与 `modelscopeCumulative`。
- 分渠道明细：魔搭只提供累计口径（平台无每日明细接口），「昨日」显示「—」，不写 0、不臆造。
- 竞品分析热度口径修正：每个渠道只取最新一条快照（不再跨天重复累加），并排除 DSH 市场参考快照。
- README 清理：删除历史遗留的重复 AI 卡片片段，补全「如何使用」，更新功能清单与适用版本至 v0.2.19。
- 新增 `verify-modelscope-stats.mjs` 专项验证（采集适配器 / 汇总口径 / 趋势日增与向前填充 / 路由 / 网站展示 全链路）。

### 0.2.18（2026-12-25）

- **一键部署全市场新增「魔搭同步（modelscope-sync）」步骤**：发布流水线自动把当前版本推送到魔搭社区数据集仓库 chendb/dsh-project-steward（国内镜像），版本来源仍是 GitHub 发布的版本（npm 包即该 tag 的发布产物）；推送后魔搭渠道自动建/迁移 listing 为 listed。
- 步骤：取当前版本 tgz（本地 npm pack，失败回退从 npm 下载）→ 匿名克隆魔搭仓库 → 为当前 tgz 追加 .gitattributes 排除规则（魔搭默认把 *.tgz 路由到 Git LFS，普通 clone 只会得到指针）→ 放入 README/LICENSE、仅保留当前版本 tgz → 提交推送，输出全部脱敏。
- 令牌：STEWARD_MODELSCOPE_TOKEN 环境变量或 STEWARD_MODELSCOPE_TOKEN_FILE 指向的令牌文件；不进日志/台账/git。未配置令牌时该步骤失败但不阻断其余渠道（可重跑）。
- dry-run 下只显示 [dry-run] 魔搭同步，不真实推送、不建 listing。
- deployAll 渠道类别映射与 _platformUrl 支持 model-community（魔搭）渠道；publishActions / 内置模板 / 	pl-deploy-all 模板同步加入 modelscope-sync。

### 0.1.0（2026-11-23）
- 🎉 首次正式发布。
- 百货分区货架 + 店铺概况数据卡 + 常驻「店铺」页签。
- 从发布渠道导入商品（npm/GitHub 账号扫描）。
- 全自动发布流水线（6 类模板 + 发布说明硬门禁 + 自动 bump patch）。
- 定时运营采集（下载/浏览独立口径 + 克隆量 + 留言/付款事件）。
- 市场竞品情报（功能逐项对比 + 雷达图 + 多因子空白研判）。
- 全项目文档标准（CHANGELOG/README/维护说明 + 逐版本更新位置标注图生成）。
- 渠道 CRUD + 候选库导入；生产实例只读保护；journal 审计。

**更新位置示意**（红虚线框标注核心界面区域）：

![0.1.0 更新位置](https://raw.githubusercontent.com/chendb888/dsh-project-steward/main/docs/images/update-0.1.0.png)

> ① 店铺导航 + 从发布渠道导入；② 分区货架商品卡（四数字）；③ 市场情报竞品对比。

## 维护说明

- **发布流程**：`node --test`（59 绿）→ 更新 CHANGELOG/README → bump version → staging 公开包（`npm pack --dry-run` 核对含 README/CHANGELOG/locale/icon/src）→ `npm publish --registry=https://registry.npmjs.org` → 推 GitHub + 更新市场条目 → 核实 npm readme 非空。
- **上架材料硬门禁**：README + CHANGELOG + locale(en/zh) + icon 必备。
- **数据**：全部本地落盘 `data/`（JSON 台账 + journal.jsonl append-only 审计，可重放重建）；凭据只存引用不落明文。
- **安全**：G3/G4 动作（下架/归档/豁免/软删除）需显式确认；readOnly 生产实例零写操作；竞品/留言文本作不可信数据。

## 数据与隐私

- 台账落盘项目目录 `data/`；凭据仅存引用位置（npmrc/gh CLI/skill/server-env），不落明文。
- 卸载不删除 `data/` 台账。

## 许可

MIT









