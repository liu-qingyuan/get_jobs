import type { EventType, Task } from './workbench'

export const EVENT_NAMES: Record<string, string> = {
  APPROVED: '材料已批准', RUNNING: '执行器已启动', PROCESS_ENDED: '执行器结束', RECOVERED: '中断恢复', DRAFT: '已生成待审核草稿',
  PROGRESS: '进展', NEEDS_INPUT: '需要人工处理', FAILED: '失败', SUBMITTING: '提交前占位（结果未知）',
  SUBMITTED: '确认已提交', EMPLOYER_STATUS: '人工核对雇主状态',
  CONTACTED: '已联系（未送达简历）', CV_DELIVERED: '简历已送达', MESSAGE_APPROVED: 'Boss 招呼语已核准',
}

export function manualReportOptions(task: Task): EventType[] {
  const application = task.kind === 'APPLICATION'
  return [
    ...(task.state === 'APPROVED' || task.state === 'NEEDS_INPUT' ? ['PROGRESS'] as const : []),
    ...(task.state === 'RUNNING' ? ['PROGRESS', 'NEEDS_INPUT', 'FAILED'] as const : []),
    ...(application && task.state === 'RUNNING' ? ['SUBMITTING'] as const : []),
    ...(application && task.state === 'UNKNOWN' ? ['SUBMITTED'] as const : []),
    ...(application ? ['EMPLOYER_STATUS'] as const : []),
  ]
}

export function reportRequiresEvidence(type: EventType) {
  return ['SUBMITTED', 'EMPLOYER_STATUS', 'CONTACTED', 'CV_DELIVERED'].includes(type)
}

export function reportConfirmation(type: EventType) {
  switch (type) {
    case 'SUBMITTING': return '提交前登记后，任务将变为结果未知；即使中断也不能自动重试。确认已到实际提交前？'
    case 'SUBMITTED': return '确认回执确实对应此岗位的这次提交？没有明确回执请保持结果未知。'
  }
}

export function canReviewBossMessage(task: Task) {
  return task.channel === 'BOSS' && task.kind === 'APPLICATION' && task.autoApply !== true && !!task.attemptId &&
    ['PENDING', 'APPROVED', 'NEEDS_INPUT', 'FAILED'].includes(task.state)
}

export function bossMessageConfirmation(task: Task, message: string) {
  return `核准 Boss「${task.company || '未指定公司'} · ${task.title}」的完整招呼语？\n\n${message}\n\n核准绑定此 task/attempt、岗位、JD、材料版本与 UTF-8 正文 SHA256；之后修改一个字、空格或换行都会使旧核准失效，必须重新核准。`
}
