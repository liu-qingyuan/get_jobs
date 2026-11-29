# get_jobs 工作 wiki

跨会话的工作记忆。每条主张带日期；涉及代码的主张写明仓库与 commit。issue、subagent 报告和对话记录只引用，不复制正文。

## 决策

- [Spec #60 拆票与自动首联决策](decisions/2026-11-29-spec-60-auto-first-contact.md) — 2026-11-29：3 张 Ticket 的切法、`CONTACTED` 终态、自动审批落点与尚未实施的边界。

## 工作方式

- [分配者模式](dispatcher-mode.md) — 2026-11-29：lead 负责拆解、派发、审核与整合；代码由全新上下文的 subagent/Codex 写。

## 来源

- Spec #60：https://github.com/liu-qingyuan/get_jobs/issues/60
- Ticket frontier：#61（publication gate，已关闭）、#62、#63、#64
