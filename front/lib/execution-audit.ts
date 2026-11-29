import type { Task, TaskState, WorkbenchState } from './workbench'
import type { PlatformDescriptor } from './platform-workspace'

type Authorization = WorkbenchState['scope']['authorizations'][number]
type Receipt = Record<string, unknown>

const taskStateLabel: Record<TaskState, string> = {
  PENDING: '待批准', APPROVED: '已批准', RUNNING: '执行中', NEEDS_INPUT: '待人工处理',
  FAILED: '执行失败', UNKNOWN: '结果待核实', CONTACTED: '已首联（未投递）', SUBMITTED: '已记录提交', COMPLETED: '已完成',
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function boundReceipt(task: Task, receipt?: Receipt): receipt is Receipt {
  return !!receipt && hasText(task.platformJobId) && receipt.jobId === task.platformJobId &&
    hasText(task.attemptId) && receipt.attemptId === task.attemptId &&
    task.claimedAttemptId === task.attemptId && hasText(receipt.proof)
}

function projectReceipts(task: Task) {
  const contact = task.contactReceipt
  const cv = task.cvReceipt
  const offerToday = task.channel === 'OFFERTODAY'
  const approval = offerToday ? undefined : task.bossMessageApproval
  const messageHash = approval
    ? approval.taskId === task.id && approval.attemptId === task.attemptId && approval.messageSha256
    : task.snapshot?.initialMessageSha256
  const autoGreeting = task.channel === 'BOSS' && contact?.contactMode === 'PLATFORM_AUTO_GREETING'
  const policyTask = task.packageId !== undefined
  const observedConversation = task.observedExecutionContext?.conversationId
  const contactBound = boundReceipt(task, contact) && (!policyTask || hasText(task.outboundClaim)) &&
    (!offerToday || (task.kind === 'APPLICATION' && hasText(contact.conversationId) && hasText(contact.messageId))) && (autoGreeting
    ? !hasText(contact.initialMessageSha256)
    : (!contact.contactMode || contact.contactMode === 'APPROVED_MESSAGE') &&
      hasText(messageHash) && contact.initialMessageSha256 === messageHash &&
      (!policyTask || !hasText(contact.conversationId) || contact.conversationId === observedConversation))
  const cvBound = contactBound && boundReceipt(task, cv) && hasText(contact.conversationId) &&
    (!policyTask || (hasText(task.cvClaim) && cv.conversationId === observedConversation)) &&
    cv.conversationId === contact.conversationId && hasText(cv.messageId) && cv.messageId !== contact.messageId &&
    hasText(task.snapshot?.resume?.sha256) && cv.resumeSha256 === task.snapshot?.resume?.sha256
  return { contact: contactBound ? contact : undefined, cv: cvBound ? cv : undefined }
}

export function projectOfferTodayAnalysis(state: Pick<WorkbenchState, 'candidates' | 'tasks'>) {
  if (!Array.isArray(state?.candidates?.jobs) || !Array.isArray(state?.tasks)) {
    throw new Error('OfferToday 投递分析数据不可用。')
  }
  const tasks = new Set<string>()
  const submitted = new Set<string>()
  const delivered = new Set<string>()
  for (const task of state.tasks) {
    if (task?.channel !== 'OFFERTODAY' || task.kind !== 'APPLICATION' || !hasText(task.id)) continue
    tasks.add(task.id)
    if (!hasText(task.attemptId)) continue
    if (task.state === 'SUBMITTED') submitted.add(task.attemptId)
    if (projectReceipts(task).cv) delivered.add(task.attemptId)
  }
  return {
    candidates: state.candidates.jobs.filter(job => job?.channel === 'OFFERTODAY').length,
    tasks: tasks.size,
    submitted: submitted.size,
    delivered: delivered.size,
  }
}

export function projectBossCycleSkips(state: Pick<WorkbenchState, 'candidates' | 'workflow'>) {
  const cycles = state.workflow?.cycles
  const jobs = state.candidates?.jobs
  if (!Array.isArray(cycles) || !Array.isArray(jobs)) return []

  const bossJobs = new Map(jobs.filter(job => job?.channel === 'BOSS').map(job => [job.id, job]))
  return cycles.flatMap(cycle => {
    if (!Array.isArray(cycle?.entries)) return []
    return cycle.entries.flatMap(entry => {
      if (entry?.status !== 'SKIP' || entry.taskId || entry.execution) return []
      const job = bossJobs.get(entry.candidateId)
      if (!job) return []
      return [{ cycleId: cycle.id, candidateId: job.id, company: job.company, title: job.title, reason: entry.reason }]
    })
  })
}

export function projectExecutionAttempts(
  state: Pick<WorkbenchState, 'tasks' | 'scope'>,
  channel: PlatformDescriptor['channel'],
) {
  if (!Array.isArray(state?.tasks)) throw new Error('执行尝试记录不可用，请重试。')
  const grants = state.scope?.authorizations
  const grantsById = new Map<string, Authorization>()
  if (Array.isArray(grants)) {
    for (const grant of grants) {
      if (hasText(grant?.id)) grantsById.set(grant.id, grant)
    }
  }

  return state.tasks.filter(task => task?.channel === channel).map(task => {
    const approval = channel === 'BOSS' ? task.bossMessageApproval : undefined
    const boundApproval = approval && hasText(task.attemptId) &&
      approval.taskId === task.id && approval.attemptId === task.attemptId ? approval : undefined
    const events = Array.isArray(task.events) ? task.events.filter(event =>
      hasText(event?.id) && hasText(event.type) && typeof event.message === 'string' &&
      [event.evidence, event.at, event.source].every(value => value == null || typeof value === 'string'),
    ) : []
    const eventError = !Array.isArray(task.events) ? '事件记录不可用。'
      : events.length !== task.events.length ? '部分事件记录不可用。' : ''
    const stages = channel === 'JOBSDB' ? [{ action: 'APPLY', id: task.outboundClaim }] : [
      { action: 'CONTACT', id: task.outboundClaim },
      { action: 'SEND_CV', id: task.cvClaim },
    ]
    const claims = stages.map(({ action, id }) => {
      const grant = id ? grantsById.get(id) : undefined
      const bound = grant?.status === 'CONSUMED' && hasText(task.attemptId) && grant.taskId === task.id &&
        grant.attemptId === task.attemptId && grant.request?.action === action &&
        (!task.executionResourceId || grant.executionResourceId === task.executionResourceId)
      return { action, id, authorization: bound ? grant : undefined }
    })
    return {
      task,
      stateLabel: taskStateLabel[task.state] ?? task.state,
      approvalSource: boundApproval?.source,
      decision: boundApproval?.decision,
      events,
      eventError,
      claims,
      claimError: claims.some(claim => claim.id) && !Array.isArray(grants) ? '授权记录不可用，请重试。' : '',
      receipts: projectReceipts(task),
    }
  })
}
