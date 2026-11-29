'use client'

import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { projectExecutionAttempts } from '@/lib/execution-audit'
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
type AuditSnapshot = Pick<WorkbenchState, 'tasks' | 'scope'>
type AuditRead =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; snapshot: AuditSnapshot; attempts: Attempt[] }

export default function ExecutionAudit({ channel }: ExecutionAuditProps) {
  const titleId = useId()
  const [read, setRead] = useState<AuditRead>({ status: 'loading' })
  const [readVersion, setReadVersion] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const [working, setWorking] = useState('')

  useEffect(() => {
    let active = true
    // A discarded setup (including Strict Mode's initial rehearsal) never starts a read.
    queueMicrotask(async () => {
      if (!active) return
      try {
        const snapshot = await workbenchGet<AuditSnapshot>('/state?refreshMatching=false')
        if (!active) return
        const attempts = projectExecutionAttempts(snapshot, channel)
        setRead({ status: 'ready', snapshot, attempts })
      } catch (error) {
        if (active) setRead({
          status: 'error',
          message: error instanceof Error ? error.message : '执行审计读取失败，请重试。',
        })
      }
    })
    return () => { active = false }
  }, [channel, readVersion])

  function reload() {
    setRead({ status: 'loading' })
    setReadVersion(version => version + 1)
  }

  function updateTask(original: Task, next: Task) {
    if (next.id !== original.id || next.attemptId !== original.attemptId || next.channel !== channel) return
    setRead(current => {
      if (current.status !== 'ready') return current
      const snapshot = {
        ...current.snapshot, tasks: current.snapshot.tasks.map(task => task === original ? next : task),
      }
      return { status: 'ready', snapshot, attempts: projectExecutionAttempts(snapshot, channel) }
    })
  }

  const selected = read.status === 'ready' ? read.attempts.find(({ task }) => task.id === selectedId) : undefined
  return <section aria-labelledby={titleId}>
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <h2 id={titleId} className="text-lg font-semibold">执行尝试</h2>
        {read.status !== 'loading' && <Button type="button" size="sm" variant="outline" onClick={reload} disabled={!!working}>
          {read.status === 'error' ? '重试' : '刷新'}
        </Button>}
      </CardHeader>
      <CardContent>
        {read.status === 'loading' && <p role="status" className="text-sm text-muted-foreground">正在读取执行尝试…</p>}
        {read.status === 'error' && <p role="alert" className="text-sm text-destructive">{read.message}</p>}
        {read.status === 'ready' && (read.attempts.length === 0
          ? <p className="text-sm text-muted-foreground">{reviewChannelLabel(channel)} 暂无执行尝试。</p>
          : <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <ul aria-label="执行尝试列表" className="max-h-[36rem] space-y-2 overflow-y-auto">
                {read.attempts.map(({ task, stateLabel }) => <li key={task.id}>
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
            </div>)}
      </CardContent>
    </Card>
  </section>
}

function AttemptEvidence({ attempt }: { attempt: Attempt }) {
  const { task, stateLabel, claims, claimError, events, eventError, receipts } = attempt
  return <>
    <div>
      <h3 className="text-lg font-semibold">{task.title}</h3>
      <p className="text-sm text-muted-foreground">{task.company} · <strong>{stateLabel}</strong></p>
      <p className="break-all text-xs text-muted-foreground">
        Task {task.id} · Attempt {task.attemptId || '未绑定'}{task.platformJobId && ` · 岗位 ID ${task.platformJobId}`}
      </p>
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
    <div>
      <h4 className="font-medium">回执</h4>
      <Receipt label="联系" receipt={receipts.contact} recorded={!!task.contactReceipt} />
      <Receipt label="简历送达" receipt={receipts.cv} recorded={!!task.cvReceipt} />
    </div>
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

function Receipt({ label, receipt, recorded }: { label: string; receipt?: Record<string, unknown>; recorded: boolean }) {
  if (!receipt) return <p className="text-sm text-muted-foreground">
    {recorded ? `${label}回执缺少本次尝试的有效绑定` : `缺少${label}回执`}
  </p>
  return <div className="mt-2 text-sm">
    <p>{label}回执{receipt.contactMode === 'PLATFORM_AUTO_GREETING' && ' · 平台自动招呼'}</p>
    <pre className="whitespace-pre-wrap break-all rounded-md bg-muted/50 p-2 text-xs">{JSON.stringify(receipt, null, 2)}</pre>
  </div>
}
