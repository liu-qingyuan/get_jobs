# ADR 0005 六平台四段式工作台

2026-11-29 · Status: accepted。关联 `CONTEXT.md`、[ADR 0003](0003-unified-workbench.md)、[ADR 0004](0004-platform-owned-delivery.md)。

## 背景

当前 Boss、Liepin、51job、Zhilian 的页面只有“平台配置 / 投递分析”两段；OfferToday、JobsDB 没有独立平台页；岗位审核和审计混在 `/workbench`。用户希望六个平台平级，每个平台页统一为“平台配置 / 投递分析 / 岗位审核 / 高级审计”，并尽量复用现有页面、配置表单和 `AnalysisContent`。

第一阶段只做 Boss、OfferToday、JobsDB 的三页四段式；Liepin、51job、Zhilian 先只保证“入口 + 登录可达”，仍保留原来的两段页面，暂不迁四段式，也不给高级审计。迁移顺序不改变旧 Worker、旧账本、claim/UNKNOWN 和旧人工入口语义。

## 决策

1. **路由与 Shell**：保留 `/boss`、`/liepin`、`/51job`、`/zhilian`；新增 `/offertoday`、`/jobsdb`。六个侧栏平台入口都打开各自平台页，全局“岗位审核”仍汇总全部渠道。平台页默认“平台配置”，四个 tab 切换保留未保存配置；旧 `/workbench?channel=` 和平台 `/analysis` 深链保留兼容。`/platforms` 仍是隐藏兼容页。
2. **前端复用**：新增共享 `PlatformWorkspace`（页头、四 tab、连接状态）和纯数据描述表；现有配置表单与 `AnalysisContent` 原样嵌入，不搬写 1000 行 JSX。岗位审核复用 `review-cards?channel=`；不新增后端 `platform registry` 或第二套 config/analysis 合同。
3. **高级审计是独立板块**：不做一个大适配器。每个板块独立标题、独立空态、独立错误、独立刷新，互不依赖；平台页只声明启用哪些板块。第一阶段：
   - Boss：`任务与 claim`、`回执 / 事件`、`Boss 招呼语核准`
   - OfferToday：`任务与 claim`、`联系 / 简历回执`、`人工报告`
   - JobsDB：`任务与 claim`、`JobsDB attempt`、`原账本（只读）`
   审计 tab 进入时只读一次 `/state`，按 channel 过滤后把切片交给各板块；板块独立是 UI/合同独立，不为每块新增接口。若未来某块数据不在 `/state`，再补只读切片接口，不建通用 registry。
4. **数据口径**：OfferToday/JobsDB 的“投递分析”分列候选、任务、已记录提交、已核实送达，不合并计数；JobsDB 的 task/attempt 与原生账本按 attemptId 关联，账本状态不冒充送达。旧三平台第一阶段不展示高级审计，也不把旧历史记录混入岗位审核。
5. **登录与 profile**：只保留一个活跃实例；Boss/Liepin/51job/Zhilian 都提供可见登录入口。Liepin 新增 `POST /api/liepin/login` + trigger；51job/智联的既有 trigger 先 `ensureReady`；前端“请先登录”改为可点击。profile 被占用时只读诊断并返回 409 + owner PID，不自动杀进程、不自动清锁；需要并行时只能显式换独立 `browser.user-data-dir` 并重新登录。
6. **UI 调本机 CLI 的边界**：浏览器不直接 spawn；统一走同源后端 API，由后端按渠道白名单、结构化参数、现有 Runner 锁和超时调用 CLI。允许连接/登录、只读发现、历史/状态查询；不得从 Shell 的挂载、轮询、切 tab 或重试中自动 apply/contact/upload/send。任务、claim、回执和人工报告仍只经显式高级/审计动作。
7. **兼容与验收**：旧 `/analysis`、`/workbench?channel=`、`/platforms` 继续可打开；第一阶段验收覆盖三页四段式、三平台登录可达、profile 409、零自动外发和六平台侧栏，随后用 `to-spec-lqy` 拆 spec/tickets。

## 后果与替代

不采用“六个平台一次性全迁”，因为 Liepin/51job/Zhilian 的能力和登录都还需核实，会把未成熟能力伪装成平行产品。不采用后端 `GET /api/platforms/{id}/*` + registry：会与四个既有控制器和 ADR 0004 的平台自有动作/账本形成两份真相，并把 Java/Python 差异硬塞进一个模型。不采用单一 `PlatformAudit` 大适配器：板块耦合会让后续新增审计类型互相影响。
