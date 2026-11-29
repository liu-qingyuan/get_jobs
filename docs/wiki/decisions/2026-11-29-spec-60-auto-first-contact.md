# Spec #60 拆票与自动首联决策

2026-11-29。代码事实以 `liu-qingyuan/get_jobs@7123d41` 为基线；该 commit 之后尚未有实施提交。来源：[Spec #60](https://github.com/liu-qingyuan/get_jobs/issues/60)、[gate #61](https://github.com/liu-qingyuan/get_jobs/issues/61)、[#62](https://github.com/liu-qingyuan/get_jobs/issues/62)、[#63](https://github.com/liu-qingyuan/get_jobs/issues/63)、[#64](https://github.com/liu-qingyuan/get_jobs/issues/64)。

## Ticket 切法

2026-11-29 发布 3 张 Ticket，依赖线性：

| Ticket | 交付 | Blocked by |
|---|---|---|
| #62 Boss 自动首联决策与审核卡 | Boss 只读 `decision`（AUTO_CONTACT/REVIEW/SKIP）+ `decisionReasons`，`ReviewCards` 展示；不改调度/发送/claim | 无 |
| #63 Boss AUTO_CONTACT 自动审批与一次首联 | cycle 按 decision 分流、`autoApply`、`autoApprove`、`CONTACTED` 终态、恰好一次 `firstContact` | #62 |
| #64 自动首联执行审计与跨平台合同回归 | 执行审计展示、cycle 合同测试（真实 `BossContactEffect` + mock `firstContact`）、五平台不回归、ADR 0005 | #63 |

发布时 publication gate #61 已关闭，三张 Ticket 均为 `ready-for-agent`。未创建 branch/worktree；工作区为 `main@7123d41`。

## 关键决策

1. **只改 Boss**：复用 `WorkbenchWorkflow`、`WorkbenchMatching`、`WorkbenchPreparation`、`BossContactEffect`、`BossJobService.firstContact`、`ReviewedApplication`、`ReviewCards`；不建通用 `PlatformAdapter`，不重写 `Boss.java`，其他五平台不动。
2. **AUTO_CONTACT 判据**：`ANALYSIS_READY` + `MATCH` + 无待核实问题 + 无 `EXPERIENCE_GAP`/`HARD_REQUIREMENT`/`NOT_APPLICABLE` + 所有 `PARTIAL` 的 `mandatoryGap`/`materialGap`/`requiresCvChange` 为 false。不引入 0.8 之类伪分数。
3. **REVIEW / SKIP**：REVIEW 零发送任务，保留原因与修改建议；SKIP 零任务，仅限范围不允许、排除/黑名单、已开始或已外发的同岗尝试、已证实的硬性不适用。同岗“已批准未外发”不算 SKIP，保留显式恢复。
4. **新增 `CONTACTED` task 终态**：用户于 2026-11-29 明确同意。当前 `CONTACTED` 只登记回执、task 停留 `UNKNOWN`，会导致成功首联仍显示未知、cycle 记 `EXCEPTION`；新终态让 cycle 把首联视为本阶段完成，但仍不写 `SUBMITTED`、不发 CV、不声明送达。该决定改变持久化 task 状态取值。
5. **自动审批落点**：`WorkbenchBossMessage.autoApprove` 只接受 `autoApply=true` 的 Boss CONTACT 任务；`source=AUTO_POLICY`，使用 `boss_config.sayHi`，绑定岗位/JD/简历/材料哈希，append-only；在 `policyTask` 的 Boss cycle 分支同事务完成（`Connection` 内部重载，避免嵌套 `store.write`）。`BossContactEffect` 首击前再 `requireCurrent` 复核；`sayHi` 为空或校验失败 → `NEEDS_INPUT`，零 `firstContact`、零 claim、零点击。手动任务与旧入口仍要求人工核准。
6. **测试所有权**：#63 独占 `BossContactEffectTest`；#64 独占 `WorkbenchCycleContractHttpTest` 与执行审计；原生 claim 仍由 `BossFirstContactTest` 验证。cycle 的 Boss fake 改验单次 CONTACT，`UNKNOWN` 用无回执样本。
7. **Codex 只读审查**（2026-11-29）：结论是保留 3 张，不拆 4 张、不并 2 张；按第 5、6 条修正。审查同时确认：自动审批不能落在任务已 `RUNNING` 之后，`findPolicyTask`/workflow/恢复/轮末判定都要识别 `CONTACTED`。

## 未做与边界

- 2026-11-29 早些时候尚未派发实施；该条已被当日晚间交付取代（见下）。整批无真实投递，未改 `debugger=0`，未操作 9532/9533、`browser-data`、`.workbench`、`.jobsdb` 或真实账号/简历。
- 不声称真实平台 E2E 或 CV 送达。
- Spec #60 正文未改；ADR 0005 的更新属于 #64。
- 本 wiki 位于公开仓库，属于内部工作记录。

## 交付（2026-11-29 晚）

- #62 `dffcc69`（含 `74535de` 旧断言修正）、#63 `3004d60`、#64 `c2453fe` 与 review 修复 `54c3b54` 均已 push 到 `main`；三张 Ticket 已关闭。
- 实现：Boss 卡片 `decision`；cycle 按决策分流；显式 cycle 的 Boss CONTACT 任务 `autoApply` + `AUTO_POLICY` 自动审批（`sayHi`，同事务）；`CONTACTED` 终态、不记 `SUBMITTED`、不进入 `SEND_CV`；执行审计显示 `AUTO_POLICY`/`USER_REVIEW`/`CONTACTED`；ADR 0005 与 `CONTEXT.md` 已更新。
- 验证：完整 `./gradlew test` 通过；`WorkbenchCycleContractHttpTest` 45、`BossContactEffectTest` 12、`WorkbenchReviewCardsHttpTest` 12、`WorkbenchBossHttpTest` 5；前端 review-cards 10、execution-audit 7、navigation 14、sidebar 9；`npm run build` 通过。
- 双轴 review：Standards 与 Spec 均 `accepted`，无 Critical/High 遗留；Standards 的两个阻塞项（CONTEXT 未同步、autoApply 任务仍显示会 409 的人工核准）已由 `54c3b54` 修复。
- 已知未关闭（Medium）：`autoApply` 任务在审批后若 JD/简历/材料变化，恢复会停在 `NEEDS_INPUT`；当前可改回原材料或修正 `sayHi` 后恢复，但没有“材料变化后重新自动核准”的路径。是否开 follow-up 待用户决定。
- 未执行真实 Boss E2E；`execution-audit.browser.mjs` 仅做语法检查（本机 front 未安装 `playwright`），未新增依赖。
- 2026-11-29 用户决定：Spec #60 保持 open，等真实 Boss 首联人工验收后再关闭；M1 记录为已知 Medium，不单独开票。

## 下一步

- 用户放行后派发 #62；review 并 commit 后再 #63、#64。
- 若后续实施推翻上述决策，新增一条注明日期的修正，不删除旧主张。
