'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { workbenchJson, type BossMessageDraft, type EventType, type Task } from '@/lib/workbench'
import {
  bossMessageConfirmation, canReviewBossMessage, EVENT_NAMES, manualReportOptions,
  reportConfirmation, reportRequiresEvidence,
} from '@/lib/workbench-task-actions'

const field = 'mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm'

export default function ExecutionAttemptActions({ task, working, setWorking, onUpdate }: {
  task: Task
  working: string
  setWorking: (label: string) => void
  onUpdate: (task: Task) => void
}) {
  const approval = task.bossMessageApproval
  const boundApproval = approval?.taskId === task.id && approval.attemptId === task.attemptId ? approval : undefined
  const [message, setMessage] = useState(boundApproval?.message ?? '')
  const [draft, setDraft] = useState<BossMessageDraft>()
  const [eventType, setEventType] = useState<EventType>()
  const [observation, setObservation] = useState('')
  const [evidence, setEvidence] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const canReview = canReviewBossMessage(task)
  const canApprove = canReview && !!task.snapshot && !!message.trim()
  const dirty = !!boundApproval && message !== boundApproval.message
  const eventOptions = manualReportOptions(task).filter(type => {
    if (task.packageId === undefined) return true
    // A stale audit snapshot cannot rule out APPROVED, where PROGRESS marks RUNNING without starting the runner.
    return type !== 'PROGRESS' && type !== 'SUBMITTING' && type !== 'SUBMITTED'
  })
  const selectedEvent = eventType && eventOptions.includes(eventType) ? eventType : eventOptions[0]

  async function act(label: string, request: () => Promise<void>) {
    if (working) return
    setWorking(label)
    setError('')
    setNotice('')
    try {
      await request()
      setNotice(`${label}成功。`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '操作失败，请稍后重试。')
    } finally {
      setWorking('')
    }
  }

  function generateDraft() {
    if (!canReview || !task.snapshot) return
    void act('生成 Boss 招呼语草稿', async () => {
      const next = await workbenchJson<BossMessageDraft>('/boss/draft', 'POST', { taskId: task.id })
      if (next.taskId !== task.id || next.attemptId !== task.attemptId || next.platformJobId !== task.platformJobId) {
        throw new Error('草稿与当前岗位或尝试不符，请刷新执行尝试。')
      }
      setDraft(next)
      setMessage(next.message)
    })
  }

  function approveMessage() {
    if (working || !canApprove || !window.confirm(bossMessageConfirmation(task, message))) return
    void act('核准 Boss 招呼语', async () => {
      const next = await workbenchJson<Task>('/boss/approve-message', 'POST', { taskId: task.id, message })
      onUpdate(next)
      setDraft(undefined)
    })
  }

  function reportEvent() {
    if (working || !selectedEvent) return
    setNotice('')
    if (!observation.trim()) return setError('请填写实际观察。')
    if (reportRequiresEvidence(selectedEvent) && !evidence.trim()) {
      return setError('提交回执或人工核对必须填写可核对的证据。')
    }
    const confirmation = reportConfirmation(selectedEvent)
    if (confirmation && !window.confirm(confirmation)) return
    void act('记录人工报告', async () => {
      const next = await workbenchJson<Task>(`/tasks/${encodeURIComponent(task.id)}/events`, 'POST', {
        type: selectedEvent, message: observation.trim(), ...(evidence.trim() ? { evidence: evidence.trim() } : {}),
      })
      onUpdate(next)
      setEventType(undefined)
      setObservation('')
      setEvidence('')
    })
  }

  return <>
    {(canReview || approval) && <section className="space-y-2 border-t pt-4" aria-label="Boss 单岗招呼语">
      <h4 className="font-medium">Boss 单岗招呼语</h4>
      {task.autoApply && <p className="text-sm text-muted-foreground">自动首联使用 Boss 配置的 sayHi，不能逐岗改写；修正平台配置后恢复同一轮。</p>}
      {boundApproval && <p className="break-all text-xs text-muted-foreground">
        {task.bossMessageApprovalValid === true && !dirty ? `已核准 v${boundApproval.version}` : `历史核准 v${boundApproval.version}`}
        {' · 正文 SHA256 '}{boundApproval.messageSha256} · 材料 {boundApproval.materialVersion} · JD {boundApproval.jdSha256}
        {' · 简历 '}{boundApproval.resumeSha256} · 事实 {boundApproval.factsSha256} · {boundApproval.approvedAt}
      </p>}
      {approval && !boundApproval && <p className="text-sm text-destructive">已记录的核准缺少本次尝试的绑定。</p>}
      {boundApproval && task.bossMessageApprovalValid === false && <p className="text-sm text-destructive">
        旧核准已失效：{task.bossMessageApprovalReason || '请核对当前岗位及冻结材料。'}
      </p>}
      {canReview && <>
        <label className="block text-sm">
          完整正文（按 UTF-8 字节核准）
          <textarea className={field} rows={5} value={message} disabled={!!working}
            onChange={event => { setMessage(event.target.value); setDraft(undefined) }} />
        </label>
        {!task.snapshot && <p className="text-sm text-muted-foreground">缺少已批准的材料快照。</p>}
        {dirty && <p className="text-sm text-muted-foreground">正文有未核准的修改。</p>}
        {draft && <p className="break-all text-xs text-muted-foreground">草稿正文 SHA256 {draft.messageSha256} · 尚未核准</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={!!working || !task.snapshot} onClick={generateDraft}>生成草稿</Button>
          <Button type="button" size="sm" disabled={!!working || !canApprove} onClick={approveMessage}>显式核准当前完整正文</Button>
        </div>
      </>}
      {!canReview && boundApproval && <pre className="whitespace-pre-wrap break-words text-sm">{boundApproval.message}</pre>}
    </section>}
    {selectedEvent && <section className="space-y-2 border-t pt-4" aria-label="人工报告">
      <h4 className="font-medium">人工报告 / 核对记录</h4>
      <label className="block text-sm">
        事件类型
        <select className={field} value={selectedEvent} disabled={!!working}
          onChange={event => { setEventType(event.target.value as EventType); setObservation(''); setEvidence(''); setError(''); setNotice('') }}>
          {eventOptions.map(type => <option key={type} value={type}>{EVENT_NAMES[type]}</option>)}
        </select>
      </label>
      <label className="block text-sm">
        {selectedEvent === 'EMPLOYER_STATUS' ? '人工查到的招聘状态' : '实际观察 / 需要处理的事项'}
        <textarea className={field} rows={2} value={observation} disabled={!!working}
          onChange={event => setObservation(event.target.value)} />
      </label>
      <label className="block text-sm">
        证据 / 回执{reportRequiresEvidence(selectedEvent) ? '（必填）' : '（可选）'}
        <input className={field} value={evidence} disabled={!!working}
          onChange={event => setEvidence(event.target.value)} />
      </label>
      <Button type="button" size="sm" variant="outline" disabled={!!working} onClick={reportEvent}>记录人工报告</Button>
    </section>}
    {working && <p role="status" className="text-sm">{working}中…</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </>
}
