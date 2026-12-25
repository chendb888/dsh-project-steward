---
name: "steward-project-intro"
description: "项目管家「一键上架」的项目介绍（AI 介绍卡）步骤：把含 AI 介绍卡（AI Usage Card）的项目介绍写进各个市场和仓库（GitHub 仓库 About、魔搭数据集简介、npm/npmmirror README），并逐项核验。"
---

# 项目介绍 · AI 介绍卡（steward-project-intro）

项目管家「一键部署全市场」工作流里的 `project-intro` 步骤（manual）由 AI 按本 SKILL 执行。
它保证：**项目的每次上架与更新，项目的各个市场和仓库都写好项目介绍，且项目介绍必须有方便 AGENT 阅读的 AI 介绍卡（AI Usage Card）**。

## 何时使用

- 一键上架 / 更新工作流运行到 `project-intro` 步骤（step kind=manual）。
- 用户说「项目介绍 / 仓库介绍 / 市场介绍 / AI 介绍卡没写 / 没更新」。

## 必须达成的结果

| 位置 | 介绍字段 | 要求 |
| --- | --- | --- |
| GitHub 仓库 | About description（≤350 字符）+ topics | 含「AI 卡片（AI Usage Card）」+ 当前版本 + 功能；topics 加 `ai-card` |
| GitHub / npm / npmmirror README | `## AI 卡片（AI Usage Card）` 章节 | 含 `适用版本：vX.Y.Z`、功能清单、如何使用 |
| 魔搭（ModelScope）数据集 | dataset description（简介）+ README | description 写 AI 介绍卡摘要；README 含 AI 卡片 |
| DSH 市场（awesome-dsh-plugin）| 市场页渲染的 README | 来自 GitHub README 的 AI 卡片（无需另写） |

## 步骤

1. **确认 README 的 AI 卡片是当前版本**
   - 读项目 README（远程项目为快照），找到 `## AI 卡片（AI Usage Card）` 章节。
   - 必须包含 `适用版本：v<当前版本>`、功能清单、如何使用。
   - 缺或旧 → 先跑 `ai-card` 步骤（`steward_release_step(runId, 'ai-card')`，会自动重写卡片并提交）。
2. **生成「AI 介绍卡」摘要**（GitHub description 上限 350 字符，取 Unicode 字符数）
   - 格式：
     `🤖 AI 卡片（AI Usage Card）见 README｜<项目名> v<版本>：给 AI 的功能清单 + 如何使用 + 当前版本。功能：<AI 卡片功能清单里的 3–5 项（去掉「（…）」括注）>。`
   - 例：`🤖 AI 卡片（AI Usage Card）见 README｜Project Steward · 项目管家 v0.2.26：给 AI 的功能清单 + 如何使用 + 当前版本。功能：分区货架、一键部署全市场工作流、版本管理与回滚、运营数据采集、销售统计与留言板。`
   - 摘要写**功能 + 用法 + 版本**，完整卡片留在 README。
3. **写 GitHub 仓库介绍（About description）**
   - 先读现状：`gh api repos/<owner>/<repo> --jq '{description,topics}'`
   - 更新 description：
     ```bash
     gh api repos/<owner>/<repo> -X PATCH -f description="<摘要>"
     ```
   - 更新 topics：**GitHub 的 PATCH repo 不改 topics**，必须用 PUT topics 接口（保留原 topics + 追加 `ai-card`）：
     ```bash
     gh api repos/<owner>/<repo>/topics -X PUT --input - <<< '{"names":["<原 topic1>","<原 topic2>","ai-card"]}'
     ```
     或 REST：`PUT https://api.github.com/repos/<owner>/<repo>/topics`，body `{"names":[...]}`。
   - 注意：PATCH repo 里带上 `topics` 字段会被 GitHub 静默忽略（返回 200 但 topics 不变）。
4. **写魔搭（ModelScope）数据集简介（description）**
   - 仓库名：项目字段 `modelscopeRepo`；没有则按 GitHub 仓库名 / npm 包名末段推导（`chendb/<repo>`）。
   - 令牌：环境变量 `STEWARD_MODELSCOPE_TOKEN` 或 `STEWARD_MODELSCOPE_TOKEN_FILE` 指向的文件（不要把令牌写进日志/台账/git）。
   - 调用：
     ```
     PATCH https://modelscope.cn/openapi/v1/datasets/<owner>/<repo>/settings
     Authorization: Bearer <token>
     Content-Type: application/json
     {"description": "<摘要>"}
     ```
   - 如果原简介含 `UNLICENSED` 许可提示（如应用图纸库），保留它：摘要 + ` 许可：UNLICENSED（公开可克隆不等同于商业再分发授权，详见 README）。`
5. **核验每个市场的 README 含 AI 卡片**
   - npm：`GET https://registry.npmjs.org/<urlencoded 包名>` → `.readme` 含 `AI 卡片`
   - npmmirror：`GET https://registry.npmmirror.com/<urlencoded 包名>` → `.readme` 含 `AI 卡片`
   - 魔搭：`GET https://modelscope.cn/openapi/v1/datasets/<repo>` → `.data.readme` 含 `AI 卡片`
   - GitHub：`gh api repos/<owner>/<repo>/readme`（或 raw README）含 `AI 卡片`
   - 任一缺失 → 该渠道项目介绍未写全，不能回填 passed。
6. **回填工作流步骤（必须）**
   - 全部通过：`steward_release_manual(runId, 'project-intro', 'passed', note='GitHub About / 魔搭简介已更新；npm/npmmirror README 含 AI 卡片')`
   - 有失败：`failed`，note 写明哪一项失败、原因。
   - 回填后 run 会继续完成（生成 release 与各渠道 listing）。

## 注意

- GitHub description 上限 350 字符；超了截断（保留关键词与版本）。
- description 写「AI 介绍卡摘要」，整张卡片在 README 的「AI 卡片（AI Usage Card）」章节。
- 每次一键上架/更新都会走到本步骤；`ai-card` 步骤负责把 README 卡片对齐当前版本。
- 不要改 awesome-dsh-plugin 的市场条目（市场页直接渲染 GitHub README，含 AI 卡片）。
- 许可：只复制原有许可提示，不自行改 license。
