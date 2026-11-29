# ADR 0005 平台工作台四段式（第一阶段）

2026-11-29 · Status: accepted。关联 `CONTEXT.md`、[ADR 0003](0003-unified-workbench.md)、[ADR 0004](0004-platform-owned-delivery.md)。

## 背景

当前 Boss、Liepin、51job、Zhilian 的页面只有“平台配置 / 投递分析”两段；OfferToday、JobsDB 没有独立平台页；岗位审核和执行记录混在 `/workbench`。用户希望六个平台平级，每个平台页统一为“平台配置 / 投递分析 / 岗位审核 / 执行审计”，并尽量复用现有页面、配置表单和 `AnalysisContent`。

第一阶段只做 Boss、OfferToday、JobsDB 的三页四段式；Liepin、51job、Zhilian 先只保证“入口 + 登录可达”，仍保留原来的两段页面，暂不迁四段式，也不给执行审计。迁移顺序不改变旧 Worker、旧账本、claim/UNKNOWN 和旧人工入口语义。

## 决策

1. **路由与 Shell**：保留 `/boss`、`/liepin`、`/51job`、`/zhilian`；新增 `/offertoday`、`/jobsdb`。六个侧栏平台入口都打开各自平台页，全局“岗位审核”仍汇总全部渠道。平台页默认“平台配置”，四个 tab 切换保留未保存配置；旧 `/workbench?channel=` 和 Boss/51job/Zhilian 的 `/analysis` 深链保留兼容。`/platforms` 仍是隐藏兼容页。
2. **前端复用**：只建 `PlatformWorkspace`（壳）、`PlatformDescriptor`（路由/渠道/启用 section）和 `ExecutionAudit`（执行审计）三个概念；岗位审核直接复用现有 `ReviewCards`，登录直接复用现有/新增平台端点。Boss 的配置表单与 `AnalysisContent` 作为 children 原样嵌入；OfferToday/JobsDB 的配置只做连接/运行时，分析只读 `/state` 切片，不新造第二套 analysis 合同。不建 `AuditBoard`、`AuditBlock`、`LoginAdapter` 这类通用抽象。
3. **两个业务视图的职责**：
   - `ReviewCards`（岗位审核）按**候选岗位**展示当前资格、匹配结论、要求/证据/缺口、准备摘要和下一步；只读，不出现 task/claim/回执。
   - `ExecutionAudit`（执行审计）按**执行尝试**展示 task/attempt、claim、回执/事件和原始账本；是证据视图，不出现匹配结论、JD 要求或下一步建议。两者只共享岗位标识，不共享结论。
4. **执行审计的 section**：只保留两个相对独立的 section：
   - `执行尝试`：task/attempt + claim + 回执/事件；Boss 招呼语核准、人工报告等写操作放在该 section 的详情里，必须显式点击，挂载/刷新/切 tab 不得触发。
   - `原始账本`：仅 JobsDB 需要，只读。
   执行审计进入时读取一次 `GET /api/workbench/state?refreshMatching=false`，不做定时轮询；按 channel 过滤后把切片交给两个 section。该分支只读状态、不刷新匹配；默认 `/state` 保持既有刷新语义，旧 `/workbench` 的 3 秒轮询保留。`/state` 整体失败时两个 section 显示同一读取错误并可重试，单个 section 投影失败只影响自身。
5. **数据口径**：OfferToday/JobsDB 的“投递分析”分列候选、任务、已记录提交、已核实送达，不合并计数；JobsDB 的 task/attempt 与原生账本只按相等的 attemptId 关联，没有 attemptId 的旧 `ORIGINAL_LEDGER`/`DIRECT_FROZEN_CLI` 行保持未关联，禁止按 jobId 或时间猜测。送达按 ADR 0004 分项映射，账本状态不冒充送达。
6. **登录与 profile**：只保留一个活跃实例；Boss/Liepin/51job/Zhilian 都提供可见登录入口。Liepin 新增 `POST /api/liepin/login` + trigger；51job/智联的既有 trigger 先 `ensureReady`；前端“请先登录”改为可点击。OfferToday/JobsDB 的显式连接分别走 `POST /api/workbench/offertoday/connect` 和 `POST /api/workbench/jobsdb/login`。profile 被占用时只读诊断并返回 409 + `reason: PROFILE_IN_USE`；owner PID 可读时附带，不可读时省略，不阻塞 409。不自动杀进程、不自动清锁；需要并行时只能显式换独立 `browser.user-data-dir` 并重新登录。
7. **UI 调本机 CLI 的边界**：浏览器不直接 spawn；统一走同源后端 API，由后端按渠道白名单、结构化参数、现有 Runner 锁和超时调用 CLI。允许连接/登录、只读发现、历史/状态查询；不得从 Shell 的挂载、轮询、切 tab 或重试中自动 apply/contact/upload/send。手动联系、申请、上传和人工报告仍只经显式高级/执行审计动作。

### 2026-11-29 · Boss 自动首联

显式启动 cycle 且当前 scope 明确授权 `CONTACT`，是 Boss 自动首联的唯一授权来源。符合 `AUTO_CONTACT` 条件的任务使用范围策略核准，招呼语审批记录为 `AUTO_POLICY`。手动任务和旧入口仍须人工核准。

工作台编排与平台执行、投递归属遵循 [ADR 0004](0004-platform-owned-delivery.md)。有效首联回执对应 `CONTACTED`，该状态仅表示首联完成。CV 送达及 `SUBMITTED` 仍须各自对应的证据。

第一阶段的自动首联仅适用于 Boss 文本 `CONTACT`。Liepin、51job、Zhilian、OfferToday 和 JobsDB 沿用各自的既有路径。已有外发能力边界继续适用，真实 Boss 端到端首联待人工验收。

## 后果与替代

不采用“六个平台一次性全迁”，因为 Liepin/51job/Zhilian 的能力和登录都还需核实，会把未成熟能力伪装成平行产品。不采用后端 `GET /api/platforms/{id}/*` + registry：会与四个既有控制器和 ADR 0004 的平台自有动作/账本形成两份真相。不采用通用的 `AuditBoard`/`AuditBlock`/`LoginAdapter`：这些抽象只会增加层数；当前两个 section 和现有控制器已足够。`/state?refreshMatching=false` 只是可选只读分支，默认 `/state` 保持既有刷新语义。tab 只是导航，不是状态机；状态图只画连接状态和既有 task/attempt 状态。
