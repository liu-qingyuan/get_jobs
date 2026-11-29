import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectBossCycleSkips, projectExecutionAttempts } from '../lib/execution-audit.ts'
import { canReviewBossMessage } from '../lib/workbench-task-actions.ts'

const task = {
  id: 'boss-task', attemptId: 'boss-attempt', channel: 'BOSS', kind: 'APPLICATION',
  platformJobId: 'job-1', title: '合成岗位', company: '合成公司', state: 'UNKNOWN',
  packageId: 'synthetic-package', outboundClaim: 'contact-claim', cvClaim: 'cv-claim', claimedAttemptId: 'boss-attempt',
  observedExecutionContext: { conversationId: 'conversation-1' },
  events: [{ id: 'event-1', type: 'PROGRESS', message: '合成执行事件', source: 'agent' }],
  bossMessageApproval: { taskId: 'boss-task', attemptId: 'boss-attempt', messageSha256: 'body-hash' },
  snapshot: { resume: { sha256: 'cv-hash' } },
}
const grant = {
  id: 'contact-claim', taskId: 'boss-task', attemptId: 'boss-attempt',
  status: 'CONSUMED', request: { action: 'CONTACT' },
}
const contact = {
  jobId: 'job-1', attemptId: 'boss-attempt', conversationId: 'conversation-1', messageId: 'message-1',
  initialMessageSha256: 'body-hash', proof: '合成联系证据',
}
const cv = {
  jobId: 'job-1', attemptId: 'boss-attempt', conversationId: 'conversation-1', messageId: 'message-2',
  resumeSha256: 'cv-hash', proof: '合成附件证据',
}

test('filters tasks by channel and binds grants to their task, attempt and phase', () => {
  const state = {
    tasks: [task, { ...task, id: 'other-task', channel: 'OFFERTODAY' }],
    scope: { authorizations: [
      grant,
      { ...grant, id: 'cv-claim', attemptId: 'old-attempt', request: { action: 'SEND_CV' } },
      { ...grant, id: 'not-claimed' },
    ] },
  }
  const [attempt, other] = projectExecutionAttempts(state, 'BOSS')
  assert.equal(other, undefined)
  assert.equal(attempt.task.id, task.id)
  assert.equal(attempt.stateLabel, '结果待核实')
  assert.deepEqual(attempt.events, task.events)
  assert.deepEqual(attempt.claims.map(({ action, id, authorization }) => [action, id, authorization]), [
    ['CONTACT', 'contact-claim', grant], ['SEND_CV', 'cv-claim', undefined],
  ])
})

test('exposes bound contact and CV evidence separately, with no CV inference from status or contact', () => {
  const project = overrides => projectExecutionAttempts({
    tasks: [{ ...task, ...overrides }], scope: { authorizations: [] },
  }, 'BOSS')[0]

  assert.deepEqual(project({ contactReceipt: contact, cvReceipt: cv }).receipts, { contact, cv })
  const contactOnly = project({ state: 'SUBMITTED', contactReceipt: contact })
  assert.equal(contactOnly.receipts.contact, contact)
  assert.equal(contactOnly.receipts.cv, undefined)
  assert.equal(contactOnly.stateLabel, '已记录提交')
  assert.equal(project({ contactReceipt: contact, cvReceipt: { ...cv, conversationId: 'other' } }).receipts.cv, undefined)
  assert.equal(project({ contactReceipt: { ...contact, attemptId: 'old-attempt' }, cvReceipt: cv }).receipts.contact, undefined)
  assert.equal(project({ contactReceipt: { ...contact, initialMessageSha256: 'other-body' } }).receipts.contact, undefined)
  assert.equal(project({ contactReceipt: contact, claimedAttemptId: undefined }).receipts.contact, undefined)
  assert.equal(project({ contactReceipt: contact, outboundClaim: undefined }).receipts.contact, undefined)
  assert.equal(project({ contactReceipt: contact, cvReceipt: cv, cvClaim: undefined }).receipts.cv, undefined)
  assert.equal(project({ contactReceipt: contact, observedExecutionContext: { conversationId: 'other' } }).receipts.contact, undefined)
  const autoGreeting = { ...contact, contactMode: 'PLATFORM_AUTO_GREETING', initialMessageSha256: undefined }
  assert.equal(project({ contactReceipt: autoGreeting }).receipts.contact, autoGreeting)
})

test('shows automatic first contact separately from manual approval and submission', () => {
  const autoApproval = { ...task.bossMessageApproval, source: 'AUTO_POLICY', decision: 'AUTO_CONTACT' }
  const contacted = { ...task, state: 'CONTACTED', bossMessageApproval: autoApproval, contactReceipt: contact, cvClaim: undefined }
  const [automatic, unknown, manual] = projectExecutionAttempts({
    tasks: [contacted, { ...contacted, state: 'UNKNOWN', contactReceipt: undefined },
      { ...task, bossMessageApproval: { ...task.bossMessageApproval, source: 'USER_REVIEW' } }],
    scope: { authorizations: [grant] },
  }, 'BOSS')

  assert.equal(automatic.approvalSource, 'AUTO_POLICY')
  assert.equal(automatic.decision, 'AUTO_CONTACT')
  assert.equal(automatic.stateLabel, '已首联（未投递）')
  assert.deepEqual(automatic.receipts, { contact, cv: undefined })
  assert.equal(automatic.claims.find(claim => claim.action === 'SEND_CV').id, undefined)
  assert.equal(unknown.approvalSource, 'AUTO_POLICY')
  assert.equal(unknown.decision, 'AUTO_CONTACT')
  assert.equal(unknown.stateLabel, '结果待核实')
  assert.deepEqual(unknown.receipts, { contact: undefined, cv: undefined })
  assert.equal(manual.approvalSource, 'USER_REVIEW')
  assert.equal(manual.decision, undefined)

  const [mismatched] = projectExecutionAttempts({
    tasks: [{ ...contacted, bossMessageApproval: { ...autoApproval, attemptId: 'old-attempt' } }],
    scope: { authorizations: [grant] },
  }, 'BOSS')
  assert.equal(mismatched.approvalSource, undefined)
  assert.equal(mismatched.decision, undefined)
})

test('shows Boss cycle skips without fabricating execution attempts', () => {
  const state = {
    tasks: [],
    scope: { authorizations: [] },
    candidates: { jobs: [
      { id: 'boss-job', channel: 'BOSS', company: '合成公司', title: '已跳过岗位' },
      { id: 'other-job', channel: 'OFFERTODAY', title: '其他平台岗位' },
    ] },
    workflow: { cycles: [{ id: 'cycle-1', entries: [
      { candidateId: 'boss-job', status: 'SKIP', reason: '范围不符' },
      { candidateId: 'boss-job', status: 'SKIP', taskId: 'existing-task' },
      { candidateId: 'boss-job', status: 'REVIEW' },
      { candidateId: 'other-job', status: 'SKIP' },
    ] }] },
  }
  assert.deepEqual(projectBossCycleSkips(state), [
    { cycleId: 'cycle-1', candidateId: 'boss-job', company: '合成公司', title: '已跳过岗位', reason: '范围不符' },
  ])
  assert.deepEqual(projectExecutionAttempts(state, 'BOSS'), [])
})

test('keeps legacy task records and isolates unavailable claims or unrelated projections', () => {
  const legacy = { ...task, attemptId: undefined, events: [{ ...task.events[0], evidence: '旧人工记录' }] }
  const [attempt] = projectExecutionAttempts({
    tasks: [legacy], scope: null, jobsdbAttempts: null, platforms: { jobsdbError: '原账本不可用' },
  }, 'BOSS')
  assert.equal(attempt.task.attemptId, undefined)
  assert.deepEqual(attempt.events, legacy.events)
  assert.equal(attempt.claims[0].id, 'contact-claim')
  assert.equal(attempt.claims[0].authorization, undefined)
  assert.ok(attempt.claimError)
  assert.throws(() => projectExecutionAttempts({ tasks: null }, 'BOSS'), /执行尝试/)
  assert.deepEqual(projectExecutionAttempts({ tasks: [] }, 'BOSS'), [])
})

test('isolates a malformed event and retains valid events, claims and receipts', () => {
  const [attempt] = projectExecutionAttempts({
    tasks: [{ ...task, events: [null, ...task.events], contactReceipt: contact }],
    scope: { authorizations: [grant] },
  }, 'BOSS')
  assert.ok(attempt.eventError)
  assert.deepEqual(attempt.events, task.events)
  assert.equal(attempt.claims[0].authorization, grant)
  assert.equal(attempt.receipts.contact, contact)
})

test('auto first-contact tasks cannot be approved from the audit UI', () => {
  const base = { channel: 'BOSS', kind: 'APPLICATION', attemptId: 'attempt-1', state: 'NEEDS_INPUT' }
  assert.equal(canReviewBossMessage({ ...base, autoApply: true }), false)
  assert.equal(canReviewBossMessage(base), true)
  assert.equal(canReviewBossMessage({ ...base, autoApply: true, state: 'UNKNOWN' }), false)
})
