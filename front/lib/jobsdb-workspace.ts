import type { Task, WorkbenchState } from './workbench'

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function projectJobsDbDelivery(task: Task) {
  const outcome = task.deliveryOutcome
  const { application, receivedAttachment: attachment } = task.receipt ?? {}
  const resumeSha256 = task.snapshot?.resume?.sha256
  const received = outcome?.cvActuallyReceived === 'confirmed with evidence' && task.state === 'SUBMITTED' &&
    hasText(task.attemptId) && application?.attemptId === task.attemptId &&
    hasText(task.jobId) && application.jobId === task.jobId && attachment?.jobId === task.jobId &&
    hasText(application.applicationId) && application.applicationId === attachment.applicationId &&
    (attachment.attemptId === undefined || attachment.attemptId === task.attemptId) &&
    hasText(resumeSha256) && attachment.sha256 === resumeSha256 && hasText(attachment.receiptId)

  return {
    acceptance: task.state,
    cv: received ? 'confirmed with evidence' : outcome?.cvActuallyReceived === 'not attempted' ? 'not attempted' : 'unknown',
    placeholder: outcome?.attemptDisposition,
  }
}

export function projectJobsDbAnalysis(state: Pick<WorkbenchState, 'candidates' | 'tasks' | 'jobsdbAttempts'>) {
  if (!Array.isArray(state?.candidates?.jobs) || !Array.isArray(state.tasks) || !Array.isArray(state.jobsdbAttempts)) {
    throw new Error('JobsDB 投递分析记录不可用，请重试。')
  }
  const tasks = state.tasks.filter(task => task?.channel === 'JOBSDB' && task.kind === 'APPLICATION')
  const submitted = new Set<string>()
  const deliveries = new Set<string>()
  for (const task of tasks) {
    if (task.state !== 'SUBMITTED' || !hasText(task.attemptId)) continue
    submitted.add(task.attemptId)
    if (projectJobsDbDelivery(task).cv === 'confirmed with evidence') deliveries.add(task.attemptId)
  }
  const legacySubmitted = new Set<string>()
  for (const attempt of state.jobsdbAttempts) {
    if (attempt?.status !== 'SUBMITTED') continue
    if (hasText(attempt.attemptId)) submitted.add(attempt.attemptId)
    else if (hasText(attempt.id)) legacySubmitted.add(attempt.id)
  }
  return {
    candidates: state.candidates.jobs.filter(candidate => candidate?.channel === 'JOBSDB').length,
    tasks: new Set(tasks.map(task => task.id).filter(hasText)).size,
    submissions: submitted.size + legacySubmitted.size,
    deliveries: deliveries.size,
  }
}

export function projectJobsDbLedger(state: Pick<WorkbenchState, 'platforms' | 'tasks' | 'jobsdbAttempts'>) {
  if (state?.platforms?.jobsdbError) throw new Error(state.platforms.jobsdbError)
  const rows = state?.platforms?.jobsdbHistory
  if (!Array.isArray(rows)) throw new Error('JobsDB 原始账本记录不可用，请重试。')

  const attemptIds = new Set<string>()
  if (Array.isArray(state.tasks)) {
    for (const task of state.tasks) {
      if (task?.channel === 'JOBSDB' && hasText(task.attemptId)) attemptIds.add(task.attemptId)
    }
  }
  if (Array.isArray(state.jobsdbAttempts)) {
    for (const attempt of state.jobsdbAttempts) {
      if (hasText(attempt?.attemptId)) attemptIds.add(attempt.attemptId)
    }
  }
  return rows.slice(0, 100).map(row => {
    if (!hasText(row?.id) || !hasText(row.status) || !hasText(row.updated_at) || !hasText(row.provenance)) {
      throw new Error('JobsDB 原始账本记录不可用，请重试。')
    }
    return { row, linkedAttemptId: hasText(row.attemptId) && attemptIds.has(row.attemptId) ? row.attemptId : undefined }
  })
}
