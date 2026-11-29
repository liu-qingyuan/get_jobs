'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { projectBossCycleSkips, projectExecutionAttempts } from '@/lib/execution-audit'
import { projectJobsDbDelivery, projectJobsDbLedger } from '@/lib/jobsdb-workspace'
import { reviewChannelLabel } from '@/lib/review-cards'
import { workbenchGet, type Task, type WorkbenchState } from '@/lib/workbench'
import { EVENT_NAMES } from '@/lib/workbench-task-actions'
import type { PlatformDescriptor } from '@/lib/platform-workspace'
import ExecutionAttemptActions from './ExecutionAttemptActions'

/** Mounted when the audit tab opens. The channel scopes all audit data and actions. */
export interface ExecutionAuditProps {
  readonly channel: PlatformDescriptor['channel']
}

type Attempt = ReturnType<typeof projectExecutionAttempts>[number]
type AuditSnapshot = Pick<WorkbenchState, 'tasks' | 'scope' | 'jobsdbAttempts' | 'platforms' | 'candidates' | 'workflow'>
type LegacyAttempt = WorkbenchState['jobsdbAttempts'][number]
type AttemptsData = { snapshot: AuditSnapshot; attempts: Attempt[]; legacy: LegacyAttempt[]; skips: ReturnType<typeof projectBossCycleSkips> }
type LedgerData = ReturnType<typeof projectJobsDbLedger>
const approvalSourceLabel = { AUTO_POLICY: 'AUTO_POLICY（自动首联）', USER_REVIEW: 'USER_REVIEW（人工核准）' }
type AuditRead<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T }

function readSection<T>(project: () => T): AuditRead<T> {
  try {
    return { status: 'ready', data: project() }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '执行审计读取失败，请重试。' }
  }
}

export default function ExecutionAudit({ channel }: ExecutionAuditProps) {
  const titleId = useId()
  const [read, setRead] = useState<AuditRead<AttemptsData>>({ status: 'loading' })
  const [ledger, setLedger] = useState<AuditRead<LedgerData>>({ status: 'loading' })
  const [selectedId, setSelectedId] = useState<string>()
  const [working, setWorking] = useState('')

  const load = useCallback(async (section: 'both' | 'attempts' | 'ledger', isActive: () => boolean = () => true) => {
    const loadAttempts = section !== 'ledger'
    const loadLedger = channel === 'JOBSDB' && section !== 'attempts'
    if (loadAttempts) setRead({ status: 'loading' })
    if (loadLedger) setLedger({ status: 'loading' })
    try {
      const snapshot = await workbenchGet<AuditSnapshot>('/state?refreshMatching=false')
      if (!isActive()) return
      if (loadAttempts) setRead(readSection(() => ({
        snapshot,
        attempts: projectExecutionAttempts(snapshot, channel),
        legacy: channel === 'JOBSDB' ? snapshot.jobsdbAttempts.filter(attempt => typeof attempt?.id === 'string') : [],
        skips: channel === 'BOSS' ? projectBossCycleSkips(snapshot) : [],
      })))
      if (loadLedger) setLedger(readSection(() => projectJobsDbLedger(snapshot)))
    } catch (error) {
      if (!isActive()) return
      const failure = { status: 'error', message: error instanceof Error ? error.message : '执行审计读取失败，请重试。' } as const
      if (loadAttempts) setRead(failure)
      if (loadLedger) setLedger(failure)
    }
  }, [channel])

  useEffect(() => {
    let active = true
    // A discarded setup (including Strict Mode's initial rehearsal) never starts a read.
    queueMicrotask(() => { if (active) void load('both', () => active) })
    return () => { active = false }
  }, [load])

  function updateTask(original: Task, next: Task) {
    if (next.id !== original.id || next.attemptId !== original.attemptId || next.channel !== channel) return
    setRead(current => {
      if (current.status !== 'ready') return current
      const snapshot = {
        ...current.data.snapshot, tasks: current.data.snapshot.tasks.map(task => task === original ? next : task),
      }
      return { status: 'ready', data: { ...current.data, snapshot, attempts: projectExecutionAttempts(snapshot, channel) } }
    })
  }

  const selected = read.status === 'ready' ? read.data.attempts.find(({ task }) => task.id === selectedId) : undefined
  return <>
  <section aria-labelledby={titleId}>
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <h2 id={titleId} className="text-lg font-semibold">执行尝试</h2>
        {read.status !== 'loading' && <Button type="button" size="sm" variant="outline" onClick={() => void load('attempts')} disabled={!!working}>
          {read.status === 'error' ? '重试' : '刷新'}
        </Button>}
      </CardHeader>
      <CardContent>
        {read.status === 'loading' && <p role="status" className="text-sm text-muted-foreground">正在读取执行尝试…</p>}
        {read.status === 'error' && <p role="alert" className="text-sm text-destructive">{read.message}</p>}
        {read.status === 'ready' && <>
          {read.data.attempts.length === 0 && read.data.legacy.length === 0 &&
            <p className="text-sm text-muted-foreground">{reviewChannelLabel(channel)} 暂无执行尝试。</p>}
          {read.data.attempts.length > 0 && <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <ul aria-label="执行尝试列表" className="max-h-[36rem] space-y-2 overflow-y-auto">
                {read.data.attempts.map(({ task, stateLabel }) => <li key={task.id}>
                  <button type="button" aria-pressed={task.id === selectedId} disabled={!!working}
                    onClick={() => setSelectedId(task.id)}
                    className="w-full rounded-lg border p-3 text-left text-sm hover:bg-muted/60 aria-pressed:border-primary aria-pressed:bg-muted">
                    <span className="block font-medium">{task.title}</span>
                    <span className="block text-muted-foreground">{task.company} · {stateLabel}</span>
                    <span className="block break-all text-xs text-muted-foreground">{task.attemptId || task.id}</span>
                  </button>
                </li>)}
              </ul>
              {selected ? <section key={JSON.stringify([selected.task.id, selected.task.attemptId])}
                className="min-w-0 space-y-4 rounded-lg border p-4" aria-label="执行尝试详情">
                <AttemptEvidence attempt={selected} />
                {channel === 'BOSS' && <ExecutionAttemptActions task={selected.task} working={working} setWorking={setWorking}
                  onUpdate={next => updateTask(selected.task, next)} />}
              </section> : <p className="text-sm text-muted-foreground">选择一条尝试查看执行记录。</p>}
            </div>}
          {read.data.skips.length > 0 && <details className="mt-4 border-t pt-3 text-sm">
            <summary className="cursor-pointer font-medium">已跳过的岗位（未创建任务）</summary>
            <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
              {read.data.skips.map(({ cycleId, candidateId, title, company, reason }) => <li key={`${cycleId}:${candidateId}`} className="rounded-md bg-muted/50 p-2">
                <p>{company} · {title} · SKIP</p>
                {reason && <p className="whitespace-pre-wrap break-words">{reason}</p>}
                <p className="break-all text-xs text-muted-foreground">轮次 {cycleId}</p>
              </li>)}
            </ul>
          </details>}
          {read.data.legacy.length > 0 && <div className={read.data.attempts.length ? 'mt-5 border-t pt-4' : ''}>
            <h3 className="font-medium">旧工作台执行记录</h3>
            <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
              {read.data.legacy.map(attempt => <li key={attempt.id} className="rounded-md border p-3 text-sm">
                <p>{attempt.status === 'UNKNOWN' ? '结果待核实' : attempt.status === 'SUBMITTED' ? '已记录提交' : attempt.status} · {attempt.at}</p>
                <p className="break-all text-muted-foreground">记录 {attempt.id} · Attempt {attempt.attemptId || '未绑定'}{attempt.jobId && ` · 岗位 ID ${attempt.jobId}`}</p>
                {attempt.reason && <p>{attempt.reason}</p>}
                {attempt.receipt && <Receipt label="申请受理" receipt={attempt.receipt} recorded />}
              </li>)}
            </ul>
          </div>}
        </>}
      </CardContent>
    </Card>
  </section>
  {channel === 'JOBSDB' && <JobsDbLedger read={ledger} reload={() => void load('ledger')} />}
  </>
}

function JobsDbLedger({ read, reload }: { read: AuditRead<LedgerData>; reload: () => void }) {
  const titleId = useId()
  return <section aria-labelledby={titleId}>
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <h2 id={titleId} className="text-lg font-semibold">原始账本</h2>
        {read.status !== 'loading' && <Button type="button" size="sm" variant="outline" onClick={reload}>
          {read.status === 'error' ? '重试' : '刷新'}
        </Button>}
      </CardHeader>
      <CardContent>
        {read.status === 'loading' && <p role="status" className="text-sm text-muted-foreground">正在读取原始账本…</p>}
        {read.status === 'error' && <p role="alert" className="text-sm text-destructive">{read.message}</p>}
        {read.status === 'ready' && (read.data.length === 0
          ? <p className="text-sm text-muted-foreground">JobsDB 暂无原始账本记录。</p>
          : <ul aria-label="最近 100 条原始账本记录" className="max-h-[36rem] space-y-2 overflow-y-auto">
            {read.data.map(({ row, linkedAttemptId }) => <li key={row.id} className="rounded-md border p-3 text-sm">
              <p className="font-medium">岗位 {row.id} · {row.status}{row.status === 'UNKNOWN' && '（结果待核实）'}</p>
              <p className="text-muted-foreground">{row.updated_at} · {row.provenance}</p>
              {row.provenanceNote && <p className="text-muted-foreground">{row.provenanceNote}</p>}
              <p className="break-all">{linkedAttemptId ? `关联执行尝试 ${linkedAttemptId}` : typeof row.attemptId === 'string' && row.attemptId.trim() ? `Attempt ${row.attemptId} · 未关联` : '无 attemptId · 未关联'}</p>
            </li>)}
          </ul>)}
      </CardContent>
    </Card>
  </section>
}

function AttemptEvidence({ attempt }: { attempt: Attempt }) {
  const { task, stateLabel, approvalSource, decision, claims, claimError, events, eventError, receipts } = attempt
  const jobsDb = task.channel === 'JOBSDB'
  const jobId = jobsDb ? task.jobId : task.platformJobId
  const approvalLabel = approvalSource && approvalSourceLabel[approvalSource]
  return <>
    <div>
      <h3 className="text-lg font-semibold">{task.title}</h3>
      <p className="text-sm text-muted-foreground">{task.company} · <strong>{stateLabel}</strong></p>
      <p className="break-all text-xs text-muted-foreground">
        Task {task.id} · Attempt {task.attemptId || '未绑定'}{jobId && ` · 岗位 ID ${jobId}`}
      </p>
      {approvalLabel && <p className="text-sm">审批来源：{approvalLabel}</p>}
      {decision && <p className="text-sm">决策：{decision}</p>}
      {task.updatedAt && <p className="text-xs text-muted-foreground">更新 {task.updatedAt}</p>}
    </div>
    <div>
      <h4 className="font-medium">分阶段 claim</h4>
      {claimError && <p role="alert" className="text-sm text-destructive">{claimError}</p>}
      <ul className="mt-2 space-y-2">
        {claims.map(({ action, id, authorization }) => <li key={action} className="rounded-md bg-muted/50 p-2 text-sm">
          <span className="font-medium">{action === 'CONTACT' ? '联系' : action === 'SEND_CV' ? '发送简历' : '申请'} · {action}</span>
          {id && <code className="block break-all text-xs">{id}</code>}
          <p className="text-muted-foreground">{authorization
            ? `${authorization.status} · 授权范围 v${authorization.scopeVersion ?? '—'}${authorization.consumedAt ? ` · ${authorization.consumedAt}` : ''}`
            : id ? '缺少本次尝试对应的授权记录' : '无已记录的 claim'}</p>
          {authorization?.result && <p className="break-words whitespace-pre-wrap">
            {authorization.result.outcome} {authorization.result.evidence}
            {authorization.result.resolution && `\n后续证据 · ${authorization.result.resolution.outcome} ${authorization.result.resolution.evidence}`}
          </p>}
        </li>)}
      </ul>
    </div>
    {jobsDb ? <JobsDbAttemptReceipts task={task} stateLabel={stateLabel} /> : <div>
      <h4 className="font-medium">回执</h4>
      <Receipt label="联系" receipt={receipts.contact} recorded={!!task.contactReceipt} />
      {task.state !== 'CONTACTED' && <Receipt label="简历送达" receipt={receipts.cv} recorded={!!task.cvReceipt} />}
    </div>}
    <div>
      <h4 className="font-medium">{task.attemptId ? '执行事件' : '任务事件（旧记录）'}</h4>
      {eventError && <p role="alert" className="text-sm text-destructive">{eventError}</p>}
      {events.length === 0
        ? !eventError && <p className="text-sm text-muted-foreground">暂无事件。</p>
        : <ol className="mt-2 max-h-72 space-y-2 overflow-y-auto">
            {events.map(item => <li key={item.id} className="rounded-md border-l-2 border-primary/40 bg-muted/50 p-2 text-sm">
              <p className="font-medium">
                {item.type === 'CV_DELIVERED' && !receipts.cv ? '简历送达报告（回执待核实）' : EVENT_NAMES[item.type] ?? item.type}
              </p>
              <p className="whitespace-pre-wrap break-words">{item.message}</p>
              {item.evidence && <p className="whitespace-pre-wrap break-all">证据 / 回执：{item.evidence}</p>}
              <p className="text-xs text-muted-foreground">{item.source || '来源未标注'}{item.at && ` · ${item.at}`}</p>
            </li>)}
          </ol>}
    </div>
  </>
}

function JobsDbAttemptReceipts({ task, stateLabel }: { task: Task; stateLabel: string }) {
  const { acceptance, cv, placeholder } = projectJobsDbDelivery(task)
  const cvLabel = { 'confirmed with evidence': '有凭据，已核实送达', 'not attempted': '未尝试', unknown: '待核实' }[cv]
  const placeholderLabel = { claimed: '已取得', duplicate: '已有占位', blocked: '未取得' }
  return <div>
    <h4 className="font-medium">回执与原生占位</h4>
    <dl className="mt-2 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
      <dt>申请受理</dt><dd>{acceptance === 'SUBMITTED' ? '已记录提交' : acceptance === 'UNKNOWN' ? stateLabel : '无已记录提交'}</dd>
      <dt>CV 实收</dt><dd>{cvLabel}</dd>
      <dt>原生占位</dt><dd>{placeholder ? placeholderLabel[placeholder] : '未记录'}</dd>
      <dt>消息</dt><dd>不适用</dd>
    </dl>
    {acceptance === 'SUBMITTED' && <Receipt label="申请受理" recorded={!!task.receipt} receipt={task.receipt} />}
  </div>
}

function Receipt({ label, receipt, recorded }: { label: string; receipt?: Record<string, unknown>; recorded: boolean }) {
  if (!receipt) return <p className="text-sm text-muted-foreground">
    {recorded ? `${label}回执缺少本次尝试的有效绑定` : `缺少${label}回执`}
  </p>
  return <div className="mt-2 text-sm">
    <p>{label}回执{receipt.contactMode === 'PLATFORM_AUTO_GREETING' && ' · 平台自动招呼'}</p>
    <pre className="whitespace-pre-wrap break-all rounded-md bg-muted/50 p-2 text-xs">{JSON.stringify(receipt, null, 2)}</pre>
  </div>
}
